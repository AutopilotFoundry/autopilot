import { BrowserWindow } from 'electron';
import { join } from 'node:path';

import { LOCALE_ARGUMENT } from '@shared/ipc';

import { currentLocale } from '../../shared/i18n';

const DEV_URL = process.env.ELECTRON_RENDERER_URL;

// Мини-окно со статусом циклов: маленькое, по настройке поверх остальных окон. Тот же интерфейс, маршрут /mini
export class MiniWindow {
  private window: BrowserWindow | null = null;

  public constructor(private readonly preload: string) {}

  public get isOpen(): boolean {
    return this.window !== null && !this.window.isDestroyed();
  }

  public toggle(alwaysOnTop: boolean): void {
    if (this.isOpen) this.close();
    else this.open(alwaysOnTop);
  }

  public open(alwaysOnTop: boolean): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.setAlwaysOnTop(alwaysOnTop, 'floating');
      this.window.show();
      return;
    }
    const window = new BrowserWindow({
      width: 340,
      height: 220,
      minWidth: 280,
      minHeight: 140,
      show: false,
      title: 'Autopilot',
      backgroundColor: '#141414',
      alwaysOnTop,
      fullscreenable: false,
      maximizable: false,
      ...(process.platform === 'darwin'
        ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 10, y: 10 } }
        : { autoHideMenuBar: true }),
      webPreferences: {
        preload: this.preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        additionalArguments: [`${LOCALE_ARGUMENT}${currentLocale()}`],
      },
    });
    if (alwaysOnTop) window.setAlwaysOnTop(true, 'floating');
    window.once('ready-to-show', () => window.show());
    window.on('closed', () => {
      this.window = null;
    });
    if (DEV_URL) void window.loadURL(`${DEV_URL}#/mini`);
    else void window.loadFile(join(__dirname, '../renderer/index.html'), { hash: '/mini' });
    this.window = window;
  }

  public close(): void {
    this.window?.close();
    this.window = null;
  }
}
