import { app } from 'electron';
import { join } from 'node:path';

import { createBacklogModule } from './modules/backlog';
import { createChatModule } from './modules/chat';
import { createIterationModule } from './modules/iteration';
import { createLoopModule, readAgentLog } from './modules/loop';
import type { LoopModule } from './modules/loop';
import { createMediaModule } from './modules/media';
import { createProjectModule } from './modules/project';
import { createPublishModule } from './modules/publish';
import type { PublishModule } from './modules/publish';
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
import { installAgentCli } from './platform/process/agent-cli';
import { ProcessRunner } from './platform/process/process-runner';
import { ShellEnvironment } from './platform/process/shell-environment';
import { UpdateChecker } from './platform/update/update-checker';
import { controlSocketPath } from './presentation/ipc/control-socket';
import { SystemClock } from './shared/clock';
import { EventBus } from './shared/event-bus';
import { t } from './shared/i18n';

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
  const settings = new SettingsRepository(dataSource, new SecretBox(), () =>
    app.getPreferredSystemLanguages(),
  );
  await settings.load();

  // Проект нельзя отключить, пока идёт его цикл; цикл собирается после проектов, поэтому проверка ссылается на него лениво
  let loop: LoopModule | null = null;
  let report: ReportModule | null = null;
  let publish: PublishModule | null = null;
  const notifier = new ElectronNotifier();
  const clock = new SystemClock();
  const projects = createProjectModule({
    dataSource,
    git,
    bus,
    parseAgentLog: readAgentLog,
    trash: new ElectronTrash(),
    loops: {
      isActive: projectId => loop?.supervisor.isActive(projectId) ?? false,
      removeWorktrees: projectId =>
        loop?.supervisor.removeWorktrees(projectId) ?? Promise.resolve(0),
    },
  });
  const iterations = createIterationModule(dataSource);
  const backlog = createBacklogModule({ dataSource, bus });
  // Бэклог прежних версий лежал файлами: при старте он переносится в базу, файлы остаются рядом с суффиксом
  for (const project of await projects.service.list()) {
    await backlog.migration
      .run(project, clock.now().toISOString())
      .catch((error: unknown) => console.error('[backlog-migration]', project.rootDir, error));
  }
  const appRoot = app.isPackaged ? process.resourcesPath : app.getAppPath();
  const agentCliDir = await installAgentCli(
    join(app.getPath('userData'), 'agent-bin'),
    process.execPath,
    join(appRoot, 'bin', 'autopilot.mjs'),
  );
  const agentCli = agentCliDir
    ? { dir: agentCliDir, socket: controlSocketPath(app.getPath('userData')) }
    : null;
  loop = createLoopModule({
    worktreesDir: join(app.getPath('userData'), 'worktrees'),
    dataSource,
    projects,
    iterations,
    backlog,
    agentCli,
    settings,
    git,
    processes,
    bus,
    clock,
    notifier,
    sleepGuard: new ElectronSleepGuard(),
    power: new ElectronPowerSource(),
    openProject,
    contentStats: { summary: projectId => publish?.stats.summary(projectId) ?? '' },
    // Конец запуска: бесплатная сводка за запуск в уведомлении; отчёт собирается после цикла, ссылка ленивая
    onRunFinished: projectId => {
      if (!settings.get().notifyRunReport || !report) return;
      void report.service
        .build(projectId, 'last-run')
        .then(summary => {
          if (summary.iterations === 0) return;
          const body = t(summary.costUsd > 0 ? 'report:run.bodyCost' : 'report:run.body', {
            count: summary.iterations,
            committed: summary.outcomes.committed,
            rolledBack: summary.outcomes['rolled-back'],
            cost: summary.costUsd.toFixed(2),
          });
          notifier.notify(t('report:run.title'), body, () => openProject(projectId));
        })
        .catch((error: unknown) => console.error('[report]', error));
    },
  });
  report = createReportModule({
    dataSource,
    projects,
    iterations,
    backlog,
    completions: loop.completions,
    clock,
    bus,
  });
  report.compactor.start();
  publish = createPublishModule({
    dataSource,
    projects: projects.service,
    secrets: settings,
    bus,
    clock,
  });
  await publish.start();
  const publisher = publish.service;
  const media = createMediaModule({
    dataSource,
    sessions: loop.taskGateway,
    secrets: settings,
    clock,
    releases: { release: (session, text) => publisher.release(session, text) },
    projects: projects.service,
  });
  const chat = createChatModule({ projects, iterations, backlog, loop, bus, clock });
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
    backlog,
    loop,
    report,
    chat,
    media,
    publish,
    updates,
  };
}

export type AutopilotApp = Awaited<ReturnType<typeof createApp>>;
