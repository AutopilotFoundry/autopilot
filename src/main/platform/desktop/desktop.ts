import { existsSync } from 'node:fs';

import { Notification, powerMonitor, powerSaveBlocker, shell } from 'electron';

export interface Notifier {
  notify(title: string, body: string, onClick?: () => void): void;
}

// Системные уведомления macOS; клик по уведомлению открывает проект
export class ElectronNotifier implements Notifier {
  public notify(title: string, body: string, onClick?: () => void): void {
    if (!Notification.isSupported()) return;
    const notification = new Notification({ title, body });
    if (onClick) notification.on('click', onClick);
    notification.show();
  }
}

export interface PowerSource {
  onBattery(): boolean;
}

export class ElectronPowerSource implements PowerSource {
  public onBattery(): boolean {
    return powerMonitor.isOnBatteryPower();
  }
}

export interface SleepGuard {
  // Мак не засыпает, пока держится хотя бы одна блокировка; возвращает функцию снятия
  hold(): () => void;
}

// Несколько циклов делят одну системную блокировку сна
export class ElectronSleepGuard implements SleepGuard {
  private holders = 0;
  private blockerId: number | null = null;

  public hold(): () => void {
    this.holders += 1;
    if (this.blockerId === null) this.blockerId = powerSaveBlocker.start('prevent-app-suspension');
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holders -= 1;
      if (this.holders === 0 && this.blockerId !== null) {
        powerSaveBlocker.stop(this.blockerId);
        this.blockerId = null;
      }
    };
  }
}

export interface Trash {
  // Папка уходит в системную корзину: удаление можно отменить из Finder или Проводника
  move(path: string): Promise<void>;
}

export class ElectronTrash implements Trash {
  public async move(path: string): Promise<void> {
    if (!existsSync(path)) return;
    await shell.trashItem(path);
  }
}
