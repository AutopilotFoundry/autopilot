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
import { join } from 'node:path';
import 'reflect-metadata';

import type { AppSettings, EnvironmentInfo } from '@shared/api';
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

app.setName('Autopilot');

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
    legacy: autopilot.legacy,
    backlog: autopilot.backlog.service,
    backlogMigration: autopilot.backlog.migration,
    taskGateway: autopilot.loop.taskGateway,
    settings: autopilot.settings,
    reports: autopilot.report.service,
    insights: autopilot.report.insights,
    review: autopilot.loop.review,
    chat: autopilot.chat.service,
    assist: autopilot.chat.assist,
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
        if (!telegramBot) throw new Error('Бот ещё не запущен');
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
      return { ok: false, error: { code: 'forbidden', message: 'Вызов не из окна приложения' } };
    }
    return router.handle(typeof channel === 'string' ? channel : '', input);
  });

  const quit = createQuit(autopilot);
  const tray = new LoopTray(resourcesDir(), {
    open: showWindow,
    softStop: projectId => autopilot.loop.supervisor.stop(projectId, 'soft'),
    toggleMini,
    quit: () => void quit(),
  });
  const refreshTray = throttle(() => void summaries.list().then(list => tray.update(list)), 500);

  autopilot.bus.subscribe(event => {
    for (const target of BrowserWindow.getAllWindows()) {
      if (!target.isDestroyed()) target.webContents.send(LOOP_EVENT_CHANNEL, event);
    }
    if (event.type === 'status') refreshTray();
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
  // Меню приложения — привычка macOS; на Windows и Linux окно обходится без строки меню
  Menu.setApplicationMenu(
    process.platform === 'darwin' || !app.isPackaged ? applicationMenu(quit) : null,
  );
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
        buttons: ['Остановить и выйти', 'Отмена'],
        defaultId: 1,
        cancelId: 1,
        message: 'Циклы ещё работают',
        detail:
          'Выход немедленно остановит их: текущие итерации прервутся, правки останутся в рабочих папках.',
      });
      if (choice.response !== 0) return;
      autopilot.loop.supervisor.stopAll('now');
    }
    confirmed = true;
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
        { role: 'about', label: 'О программе Autopilot' },
        { type: 'separator' },
        { role: 'hide', label: 'Скрыть Autopilot' },
        { label: 'Выйти из Autopilot', accelerator: 'Cmd+Q', click: () => void quit() },
      ],
    },
    { role: 'editMenu', label: 'Правка' },
    // Перезагрузка и инструменты разработчика только при разработке; ⌘0 и ⌘1…9 остаются окну для переходов
    {
      label: 'Вид',
      submenu: app.isPackaged
        ? [{ role: 'togglefullscreen', label: 'Во весь экран' }]
        : [
            { role: 'reload' },
            { role: 'toggleDevTools' },
            { type: 'separator' },
            { role: 'togglefullscreen', label: 'Во весь экран' },
          ],
    },
    { role: 'windowMenu', label: 'Окно' },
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
    'Autopilot не запустился',
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  );
  app.exit(1);
}

// Системные элементы окна (полосы прокрутки, меню) рисуются в схеме темы: тёмной, светлой или как в системе
function nativeThemeOf(theme: AppSettings['theme']): 'system' | 'light' | 'dark' {
  return themeScheme(theme);
}
