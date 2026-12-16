import { BrowserWindow, session, shell } from 'electron';
import { join } from 'node:path';

import { LOCALE_ARGUMENT } from '@shared/ipc';

import { currentLocale } from '../../shared/i18n';

const DEV_URL = process.env.ELECTRON_RENDERER_URL;

// Окно — недоверенный слой: песочница, без Node, без навигации и без запросов разрешений.
// Ссылки наружу открываются в браузере
export function createMainWindow(iconPath: string): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#141414',
    // На macOS кнопки окна встроены в боковую панель; Windows и Linux получают системную рамку
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 18 } }
      : { autoHideMenuBar: true }),
    // Иконка окна нужна Linux: macOS и Windows берут её из сборки
    icon: iconPath,
    title: 'Autopilot',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      additionalArguments: [`${LOCALE_ARGUMENT}${currentLocale()}`],
    },
  });
  window.once('ready-to-show', () => window.show());
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  if (DEV_URL) void window.loadURL(DEV_URL);
  else void window.loadFile(join(__dirname, '../renderer/index.html'));
  return window;
}

// Приложению не нужны камера, микрофон и прочие разрешения: все запросы отклоняются
export function denyPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
    callback(false),
  );
}

// Вызовы API принимаются только от страницы самого приложения
export function isAppUrl(url: string): boolean {
  if (DEV_URL && url.startsWith(DEV_URL)) return true;
  return url.startsWith('file://') && url.includes('/renderer/index.html');
}
