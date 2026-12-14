import { app } from 'electron';
import { join } from 'node:path';

import { createChatModule } from './modules/chat';
import { createIterationModule } from './modules/iteration';
import { createLegacyImportModule } from './modules/legacy-import';
import { createLoopModule, readAgentLog } from './modules/loop';
import type { LoopModule } from './modules/loop';
import { createProjectModule } from './modules/project';
import { createReportModule } from './modules/report';
import type { ReportModule } from './modules/report';
import { SettingsRepository } from './modules/settings';
import { openDatabase } from './platform/database/data-source';
import { adoptPreviousDatabase } from './platform/database/legacy-storage';
import {
  ElectronNotifier,
  ElectronPowerSource,
  ElectronSleepGuard,
  ElectronTrash,
} from './platform/desktop/desktop';
import { SecretBox } from './platform/desktop/secret-box';
import { GitClient } from './platform/git/git.client';
import { ProcessRunner } from './platform/process/process-runner';
import { ShellEnvironment } from './platform/process/shell-environment';
import { UpdateChecker } from './platform/update/update-checker';
import { SystemClock } from './shared/clock';
import { EventBus } from './shared/event-bus';

// Корень композиции: здесь и только здесь создаются адаптеры и собираются модули
// openWindow(null) — просто показать окно, без перехода к проекту
export async function createApp(openWindow: (projectId: string | null) => void) {
  const openProject = (projectId: string): void => openWindow(projectId);
  const databaseFile = join(app.getPath('userData'), 'autopilot.db');
  await adoptPreviousDatabase(app.getPath('appData'), databaseFile);
  const dataSource = await openDatabase(databaseFile);
  const environment = new ShellEnvironment();
  const processes = new ProcessRunner(environment);
  const git = new GitClient(processes);
  const bus = new EventBus();
  const settings = new SettingsRepository(dataSource, new SecretBox());
  await settings.load();

  // Проект нельзя отключить, пока идёт его цикл; цикл собирается после проектов, поэтому проверка ссылается на него лениво
  let loop: LoopModule | null = null;
  let report: ReportModule | null = null;
  const notifier = new ElectronNotifier();
  const clock = new SystemClock();
  const projects = createProjectModule({
    dataSource,
    git,
    bus,
    parseAgentLog: readAgentLog,
    trash: new ElectronTrash(),
    loops: { isActive: projectId => loop?.supervisor.isActive(projectId) ?? false },
  });
  const iterations = createIterationModule(dataSource);
  loop = createLoopModule({
    dataSource,
    projects,
    iterations,
    settings,
    git,
    processes,
    bus,
    clock,
    notifier,
    sleepGuard: new ElectronSleepGuard(),
    power: new ElectronPowerSource(),
    openProject,
    // Конец запуска: бесплатная сводка за запуск в уведомлении; отчёт собирается после цикла, ссылка ленивая
    onRunFinished: projectId => {
      if (!settings.get().notifyRunReport || !report) return;
      void report.service
        .build(projectId, 'last-run')
        .then(summary => {
          if (summary.iterations === 0) return;
          const body = `${summary.iterations} итер.: готово ${summary.outcomes.committed}, откатов ${summary.outcomes['rolled-back']}${summary.costUsd > 0 ? `, $${summary.costUsd.toFixed(2)}` : ''}`;
          notifier.notify('Отчёт за запуск', body, () => openProject(projectId));
        })
        .catch((error: unknown) => console.error('[report]', error));
    },
  });
  report = createReportModule({
    dataSource,
    projects,
    iterations,
    completions: loop.completions,
    clock,
    bus,
  });
  report.compactor.start();
  const legacy = createLegacyImportModule(projects, iterations);
  const chat = createChatModule({ projects, iterations, loop, bus, clock });
  const updates = new UpdateChecker({
    processes,
    bus,
    notifier,
    currentVersion: app.getVersion(),
    cwd: app.getPath('userData'),
    enabled: () => settings.get().checkUpdates,
    openWindow: () => openWindow(null),
  });
  updates.start();

  return {
    dataSource,
    environment,
    git,
    bus,
    settings,
    projects,
    iterations,
    loop,
    legacy,
    report,
    chat,
    updates,
  };
}

export type AutopilotApp = Awaited<ReturnType<typeof createApp>>;
