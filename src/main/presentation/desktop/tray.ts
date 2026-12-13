import { Menu, nativeImage, Tray } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';

import type { ProjectSummary } from '@shared/api';
import type { LoopPhase } from '@shared/loop';

const PHASE_LABELS: Record<LoopPhase, string> = {
  stopped: 'остановлен',
  starting: 'запускается',
  working: 'работает',
  verifying: 'проверка',
  fixing: 'починка',
  'rolling-back': 'откат',
  'idle-pause': 'пауза',
  'fail-pause': 'пауза после отката',
  'waiting-limit': 'ждёт лимит',
  'waiting-schedule': 'ждёт рабочего окна',
  'waiting-power': 'ждёт зарядки',
  stopping: 'останавливается',
};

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
      active.length > 0 ? `Autopilot: работает циклов — ${active.length}` : 'Autopilot',
    );
    const items: MenuItemConstructorOptions[] = projects.map(project => ({
      label: `${project.name} — ${PHASE_LABELS[project.status.phase]}${project.status.iteration ? ` · №${project.status.iteration}` : ''}`,
      submenu: [
        { label: 'Открыть', click: () => this.actions.open(project.id) },
        {
          label: project.status.stopRequested
            ? 'Остановится после итерации'
            : 'Остановить после итерации',
          enabled: project.status.phase !== 'stopped' && !project.status.stopRequested,
          click: () => this.actions.softStop(project.id),
        },
      ],
    }));
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(items.length > 0 ? items : [{ label: 'Проектов нет', enabled: false }]),
        { type: 'separator' },
        { label: 'Открыть Autopilot', click: () => this.actions.open(null) },
        { label: 'Мини-окно', click: () => this.actions.toggleMini() },
        { label: 'Выйти', click: () => this.actions.quit() },
      ]),
    );
  }

  public destroy(): void {
    this.tray.destroy();
  }
}
