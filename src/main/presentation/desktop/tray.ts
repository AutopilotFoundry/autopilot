import { Menu, nativeImage, Tray } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';

import type { ProjectSummary } from '@shared/api';

import { t } from '../../shared/i18n';

export interface TrayActions {
  open(projectId: string | null): void;
  softStop(projectId: string): void;
  toggleMini(): void;
  quit(): void;
}

// Значок в строке меню: число работающих циклов и быстрые действия без окна
export class LoopTray {
  private readonly tray: Tray;

  public constructor(
    resourcesDir: string,
    private readonly actions: TrayActions,
  ) {
    // macOS красит шаблонный значок под тему строки меню; Windows и Linux показывают цветной
    const isMac = process.platform === 'darwin';
    const image = nativeImage.createFromPath(
      join(resourcesDir, isMac ? 'trayTemplate.png' : 'tray.png'),
    );
    if (isMac) image.setTemplateImage(true);
    this.tray = new Tray(image);
    this.tray.setToolTip('Autopilot');
    this.update([]);
  }

  public update(projects: ProjectSummary[]): void {
    const active = projects.filter(project => project.status.phase !== 'stopped');
    // Число работающих циклов рядом со значком умеет показывать только macOS
    if (process.platform === 'darwin')
      this.tray.setTitle(active.length > 0 ? String(active.length) : '');
    this.tray.setToolTip(
      active.length > 0 ? t('desktop:tray.running', { count: active.length }) : 'Autopilot',
    );
    const items: MenuItemConstructorOptions[] = projects.map(project => ({
      label: `${project.name} — ${t(`loop:phase.${project.status.phase}`)}${project.status.iteration ? ` · ${t('desktop:tray.iteration', { number: project.status.iteration })}` : ''}`,
      submenu: [
        { label: t('desktop:tray.open'), click: () => this.actions.open(project.id) },
        {
          label: project.status.stopRequested
            ? t('desktop:tray.stopping')
            : t('desktop:tray.stopAfter'),
          enabled: project.status.phase !== 'stopped' && !project.status.stopRequested,
          click: () => this.actions.softStop(project.id),
        },
      ],
    }));
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(items.length > 0 ? items : [{ label: t('desktop:tray.noProjects'), enabled: false }]),
        { type: 'separator' },
        { label: t('desktop:tray.openApp'), click: () => this.actions.open(null) },
        { label: t('desktop:tray.mini'), click: () => this.actions.toggleMini() },
        { label: t('desktop:tray.quit'), click: () => this.actions.quit() },
      ]),
    );
  }

  public destroy(): void {
    this.tray.destroy();
  }
}
