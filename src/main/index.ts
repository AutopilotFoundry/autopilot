import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  shell,
} from 'electron';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import 'reflect-metadata';

import type { AppSettings, EnvironmentInfo } from '@shared/api';
import type { Locale } from '@shared/i18n';
import { API_INVOKE_CHANNEL, LOOP_EVENT_CHANNEL } from '@shared/ipc';
import { themeScheme } from '@shared/themes';

import { createApp } from './app';
import type { AutopilotApp } from './app';
import { DigestDelivery } from './platform/notify/digest-delivery';
import { TelegramClient } from './platform/telegram/telegram-client';
import { scheduleDevCaptures } from './presentation/desktop/dev-capture';
import { DigestScheduler } from './presentation/desktop/digest-scheduler';
import { createMainWindow, denyPermissions, isAppUrl } from './presentation/desktop/main-window';
import { MiniWindow } from './presentation/desktop/mini-window';
import { LoopTray } from './presentation/desktop/tray';
import { ApiRouter } from './presentation/ipc/api-router';
import { ControlSocket, controlSocketPath } from './presentation/ipc/control-socket';
import { IterationDiffQuery } from './presentation/ipc/iteration-diff.query';
import { ProjectSummaryQuery } from './presentation/ipc/project-summary.query';
import { TelegramBot } from './presentation/telegram/telegram-bot';
import { TelegramCommands } from './presentation/telegram/telegram-commands';
import { TelegramEvents } from './presentation/telegram/telegram-events';
import { currentLocale, setLocale, t } from './shared/i18n';

app.setName('Autopilot');
// Отдельная папка данных для разработки (снимки окна, песочница): своя база, свой сокет, своя блокировка второго
// окна. Прежние базы рядом с ней не подхватываются, поэтому рабочие проекты песочница не видит. В сборке не работает
const devUserData = app.isPackaged ? undefined : process.env.AUTOPILOT_USER_DATA;
if (devUserData) {
  app.setPath('appData', devUserData);
  app.setPath('userData', devUserData);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void app.whenReady().then(bootstrap).catch(fatal);
}

let window: BrowserWindow | null = null;

function resourcesDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'resources')
    : join(app.getAppPath(), 'resources');
}

function showWindow(projectId: string | null): void {
  if (!window || window.isDestroyed()) window = createMainWindow(join(resourcesDir(), 'icon.png'));
  if (projectId) window.webContents.send(LOOP_EVENT_CHANNEL, { type: 'navigate', projectId });
  window.show();
  window.focus();
}

async function bootstrap(): Promise<void> {
  denyPermissions();
  const autopilot = await createApp(showWindow);
  void setLocale(autopilot.settings.get().locale);
  nativeTheme.themeSource = nativeThemeOf(autopilot.settings.get().theme);
  const mini = new MiniWindow(join(__dirname, '../preload/index.js'));
  const toggleMini = (): void => mini.toggle(autopilot.settings.get().miniWindow.alwaysOnTop);
  const digest = new DigestScheduler(
    autopilot.settings,
    autopilot.report.digest,
    new DigestDelivery(),
  );
  digest.start();
  const telegram = new TelegramClient();
  // Бот создаётся до роутера (окно просит у него код привязки), а команды получают роутер после
  let telegramBot: TelegramBot | null = null;
  const summaries = new ProjectSummaryQuery(
    autopilot.projects.service,
    autopilot.backlog.service,
    autopilot.iterations.repository,
    autopilot.loop.supervisor,
  );
  const router = new ApiRouter({
    projects: autopilot.projects.service,
    summaries,
    files: autopilot.projects.files,
    iterations: autopilot.iterations.repository,
    loops: autopilot.loop.supervisor,
    backlog: autopilot.backlog.service,
    backlogMigration: autopilot.backlog.migration,
    taskGateway: autopilot.loop.taskGateway,
    settings: autopilot.settings,
    reports: autopilot.report.service,
    insights: autopilot.report.insights,
    review: autopilot.loop.review,
    chat: autopilot.chat.service,
    assist: autopilot.chat.assist,
    media: autopilot.media.service,
    library: autopilot.media.library,
    publish: autopilot.publish.service,
    updates: autopilot.updates,
    diffs: new IterationDiffQuery(
      autopilot.iterations.repository,
      autopilot.projects.service,
      autopilot.git,
    ),
    desktop: {
      ...desktopActions(autopilot),
      toggleMini,
      sendDigestNow: () => digest.sendNow(),
      telegramLink: async () => {
        if (!telegramBot) throw new Error(t('errors:botNotStarted'));
        return telegramBot.createLink();
      },
      // Папка данных приложения: база, сокет CLI; открывается только она, путь не приходит из окна
      openDataFolder: async () => {
        const error = await shell.openPath(app.getPath('userData'));
        if (error) throw new Error(error);
      },
    },
  });

  // Вызовы API принимаются только от страницы самого приложения
  ipcMain.handle(API_INVOKE_CHANNEL, (event, channel: unknown, input: unknown) => {
    if (!event.senderFrame || !isAppUrl(event.senderFrame.url)) {
      return { ok: false, error: { code: 'forbidden', message: t('errors:forbiddenCall') } };
    }
    return router.handle(typeof channel === 'string' ? channel : '', input);
  });

  const quit = createQuit(autopilot);
  // Меню приложения — привычка macOS; на Windows и Linux окно обходится без строки меню.
  // Пересобирается при смене языка
  const setApplicationMenu = (): void =>
    Menu.setApplicationMenu(
      process.platform === 'darwin' || !app.isPackaged ? applicationMenu(quit) : null,
    );
  const tray = new LoopTray(resourcesDir(), {
    open: showWindow,
    softStop: projectId => autopilot.loop.supervisor.stop(projectId, 'soft', 'tray'),
    toggleMini,
    quit: () => void quit(),
  });
  const refreshTray = throttle(() => void summaries.list().then(list => tray.update(list)), 500);

  autopilot.bus.subscribe(event => {
    for (const target of BrowserWindow.getAllWindows()) {
      if (!target.isDestroyed()) target.webContents.send(LOOP_EVENT_CHANNEL, event);
    }
    if (event.type === 'status') refreshTray();
    if (event.type === 'locale') {
      refreshTray();
      setApplicationMenu();
      void telegramBot
        ?.refreshLocale()
        .catch((error: unknown) => console.warn('[telegram]', error));
    }
  });

  telegramBot = new TelegramBot(
    telegram,
    autopilot.settings,
    new TelegramCommands(router, autopilot.settings),
  );
  telegramBot.start();
  const telegramEvents = new TelegramEvents(
    telegram,
    autopilot.settings,
    autopilot.bus,
    autopilot.projects.service,
    autopilot.report.service,
  );
  telegramEvents.start();

  const socket = new ControlSocket(controlSocketPath(app.getPath('userData')), router);
  socket.listen();
  setApplicationMenu();
  if (!app.isPackaged)
    app.dock?.setIcon(nativeImage.createFromPath(join(resourcesDir(), 'icon.png')));

  showWindow(null);
  if (autopilot.settings.get().miniWindow.enabled)
    mini.open(autopilot.settings.get().miniWindow.alwaysOnTop);
  scheduleDevCaptures(() => window, app.isPackaged);
  for (const note of await autopilot.loop.supervisor.recoverAfterCrash())
    console.warn(`[recovery] ${note}`);
  refreshTray();

  app.on('second-instance', () => showWindow(null));
  app.on('activate', () => showWindow(null));
  // Закрытое окно не останавливает циклы: приложение остаётся в строке меню
  app.on('window-all-closed', () => {
    if (
      !autopilot.settings.get().keepRunningInTray &&
      autopilot.loop.supervisor.activeCount() === 0
    )
      void quit();
  });
  app.on('will-quit', () => {
    digest.stop();
    autopilot.publish.service.stop();
    telegramBot?.stop();
    telegramEvents.stop();
    socket.close();
    tray.destroy();
    void autopilot.dataSource.destroy();
  });
}

// Выход при работающих циклах останавливает их немедленно, но только с согласия человека
function createQuit(autopilot: AutopilotApp): () => Promise<void> {
  let confirmed = false;
  const quit = async (): Promise<void> => {
    if (autopilot.loop.supervisor.activeCount() > 0) {
      const choice = await dialog.showMessageBox({
        type: 'warning',
        buttons: [t('desktop:quit.stop'), t('desktop:quit.cancel')],
        defaultId: 1,
        cancelId: 1,
        message: t('desktop:quit.message'),
        detail: t('desktop:quit.detail'),
      });
      if (choice.response !== 0) return;
      autopilot.loop.supervisor.stopAll('now');
    }
    confirmed = true;
    // Серверы и контейнеры слотов не переживают приложение: их команды остановки отрабатывают до выхода
    await autopilot.loop.supervisor.stopEnvironments();
    app.quit();
  };
  app.on('before-quit', event => {
    if (confirmed) return;
    event.preventDefault();
    void quit();
  });
  return quit;
}

function desktopActions(autopilot: AutopilotApp) {
  return {
    async pickFolder(title: string): Promise<string | null> {
      const result = await dialog.showOpenDialog({
        title,
        properties: ['openDirectory', 'createDirectory'],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    async saveImage(name: string, png: Buffer): Promise<string | null> {
      const result = await dialog.showSaveDialog({
        defaultPath: join(app.getPath('downloads'), name),
        filters: [{ name: 'PNG', extensions: ['png'] }],
      });
      if (result.canceled || !result.filePath) return null;
      await writeFile(result.filePath, png);
      return result.filePath;
    },
    openExternal(url: string): Promise<void> {
      return shell.openExternal(url);
    },
    async openPath(path: string): Promise<void> {
      const error = await shell.openPath(path);
      if (error) throw new Error(error);
    },
    // Тема окна и системных элементов (меню, диалоги, полосы прокрутки) из настроек
    applyTheme(theme: AppSettings['theme']): void {
      nativeTheme.themeSource = nativeThemeOf(theme);
    },
    // Язык главного процесса и всех окон; меню и трей пересобираются по событию locale
    applyLocale(locale: Locale): void {
      if (locale === currentLocale()) return;
      void setLocale(locale);
      autopilot.bus.publish({ type: 'locale', locale });
    },
    probeAgent(command: string): Promise<string | null> {
      return autopilot.loop.agents.probe(command);
    },
    opencodeModels(): Promise<string[]> {
      return autopilot.loop.agents.opencode.models();
    },
    checkBrowser(): Promise<{ connected: boolean; detail: string }> {
      return autopilot.loop.agents.claude.checkBrowser(app.getPath('userData'));
    },
    async environment(): Promise<EnvironmentInfo> {
      const { agents } = autopilot.loop;
      const presets = autopilot.settings.get().customAgents;
      const [claude, codex, opencode, gitVersion, custom] = await Promise.all([
        agents.claude.version(),
        agents.codex.version(),
        agents.opencode.version(),
        autopilot.git.version(app.getPath('userData')),
        Promise.all(presets.map(preset => agents.probe(preset.command))),
      ]);
      return {
        agents: [
          { provider: 'claude', version: claude },
          { provider: 'codex', version: codex },
          { provider: 'opencode', version: opencode },
        ],
        customAgents: presets.map((preset, index) => ({
          id: preset.id,
          version: custom[index] ?? null,
        })),
        gitVersion,
        shellPath: autopilot.environment.variables.PATH ?? '',
        platform:
          process.platform === 'darwin' ||
          process.platform === 'win32' ||
          process.platform === 'linux'
            ? process.platform
            : 'other',
      };
    },
  };
}

function applicationMenu(quit: () => Promise<void>): Menu {
  return Menu.buildFromTemplate([
    {
      label: 'Autopilot',
      submenu: [
        { role: 'about', label: t('desktop:menu.about') },
        { type: 'separator' },
        { role: 'hide', label: t('desktop:menu.hide') },
        { label: t('desktop:menu.quit'), accelerator: 'Cmd+Q', click: () => void quit() },
      ],
    },
    { role: 'editMenu', label: t('desktop:menu.edit') },
    // Перезагрузка и инструменты разработчика только при разработке; ⌘0 и ⌘1…9 остаются окну для переходов
    {
      label: t('desktop:menu.view'),
      submenu: app.isPackaged
        ? [{ role: 'togglefullscreen', label: t('desktop:menu.fullscreen') }]
        : [
            { role: 'reload' },
            { role: 'toggleDevTools' },
            { type: 'separator' },
            { role: 'togglefullscreen', label: t('desktop:menu.fullscreen') },
          ],
    },
    { role: 'windowMenu', label: t('desktop:menu.window') },
  ]);
}

// Вызов не чаще раза в заданный интервал: статусы приходят пачками
function throttle(action: () => void, ms: number): () => void {
  let timer: NodeJS.Timeout | null = null;
  return () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      action();
    }, ms);
  };
}

function fatal(error: unknown): void {
  // В консоль тоже: диалог не виден при запуске из терминала без экрана
  console.error('[fatal]', error);
  dialog.showErrorBox(
    t('desktop:fatal'),
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  );
  app.exit(1);
}

// Системные элементы окна (полосы прокрутки, меню) рисуются в схеме темы: тёмной, светлой или как в системе
function nativeThemeOf(theme: AppSettings['theme']): 'system' | 'light' | 'dark' {
  return themeScheme(theme);
}
