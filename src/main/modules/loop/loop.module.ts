import type { DataSource } from 'typeorm';

import type { Notifier, PowerSource, SleepGuard } from '../../platform/desktop/desktop';
import type { GitClient } from '../../platform/git/git.client';
import type { ProcessRunner } from '../../platform/process/process-runner';
import type { Clock } from '../../shared/clock';
import type { EventBus } from '../../shared/event-bus';
import type { BacklogModule } from '../backlog';
import type { IterationModule } from '../iteration';
import type { ProjectModule } from '../project';
import type { SettingsRepository } from '../settings';

import { AcceptanceService } from './application/acceptance.service';
import { AgentCompletionService } from './application/agent-completion.service';
import { AgentSessionService } from './application/agent-session.service';
import type { AgentCli } from './application/agent-session.service';
import { AgentTaskGateway } from './application/agent-task.gateway';
import { CodeReviewService } from './application/code-review.service';
import { IterationRunner } from './application/iteration-runner.service';
import { LoopSupervisor } from './application/loop-supervisor';
import { SlotEnvironments } from './application/parallel/slot-environments';
import { WorktreePool } from './application/parallel/worktree-pool';
import { PromptRenderer } from './application/prompt-renderer';
import type { ContentStatsSource } from './application/prompt-renderer';
import { ProtectedPathsGuard } from './application/protected-paths.guard';
import { ReviewService } from './application/review.service';
import { RollbackService } from './application/rollback.service';
import { VerificationService } from './application/verification.service';
import { VideoCheckService } from './application/video-check.service';
import { AcceptancePolicy } from './domain/polices/acceptance.policy';
import { AgentProfilePolicy } from './domain/polices/agent-profile.policy';
import { AgentTaskViewPolicy } from './domain/polices/agent-task-view.policy';
import { BacklogReviewPolicy } from './domain/polices/backlog-review.policy';
import { BranchPolicy } from './domain/polices/branch.policy';
import { CodeReviewPolicy } from './domain/polices/code-review.policy';
import { CommandBanPolicy } from './domain/polices/command-ban.policy';
import { ContentBriefPolicy } from './domain/polices/content-brief.policy';
import { CostAnomalyPolicy } from './domain/polices/cost-anomaly.policy';
import { DocsUpkeepPolicy } from './domain/polices/docs-upkeep.policy';
import { DurationAnomalyPolicy } from './domain/polices/duration-anomaly.policy';
import { FrameReviewPolicy } from './domain/polices/frame-review.policy';
import { GitGuardPolicy } from './domain/polices/git-guard.policy';
import { HumanCheckPolicy } from './domain/polices/human-check.policy';
import { IterationOutcomePolicy } from './domain/polices/iteration-outcome.policy';
import { LimitPolicy } from './domain/polices/limit.policy';
import { RunBudgetPolicy } from './domain/polices/run-budget.policy';
import { SchedulePolicy } from './domain/polices/schedule.policy';
import { SlotSchedulingPolicy } from './domain/polices/slot-scheduling.policy';
import { TaskBlockPolicy } from './domain/polices/task-block.policy';
import { VideoFormatPolicy } from './domain/polices/video-format.policy';
import { AgentRegistry } from './infrastructure/agents/agent-registry';
import { ProcessForeignLoopDetector } from './infrastructure/foreign-loop.detector';
import { RunJournalRepository } from './infrastructure/persistence/run-journal.repository';

export interface LoopModuleDeps {
  dataSource: DataSource;
  projects: ProjectModule;
  iterations: IterationModule;
  backlog: BacklogModule;
  // Команда autopilot для агентов; null — установить не удалось, сессии работают без бэклога
  agentCli: AgentCli | null;
  settings: SettingsRepository;
  git: GitClient;
  processes: ProcessRunner;
  bus: EventBus;
  clock: Clock;
  notifier: Notifier;
  sleepGuard: SleepGuard;
  power: PowerSource;
  onRunFinished: (projectId: string, startedAt: string) => void;
  // Папка копий репозиториев для параллельной работы (в данных приложения)
  worktreesDir: string;
  // Открыть проект в окне: по клику на уведомление
  openProject: (projectId: string) => void;
  // Что зашло по просмотрам у видео-проектов: строка в промпт планирования
  contentStats: ContentStatsSource;
}

// Сборка цикла: политики, сервисы и адаптеры. Наружу выходят супервизор и агенты (их версии видны в настройках)
export function createLoopModule(deps: LoopModuleDeps) {
  const agents = new AgentRegistry(deps.processes, deps.settings);
  const limits = new LimitPolicy();
  const completions = new AgentCompletionService(agents, limits);
  const branches = new BranchPolicy();
  const verification = new VerificationService(
    deps.git,
    deps.processes,
    new VideoCheckService(
      deps.git,
      deps.processes,
      completions,
      new VideoFormatPolicy(),
      new FrameReviewPolicy(),
    ),
  );
  const rollback = new RollbackService(deps.git, deps.processes, branches);
  const taskView = new AgentTaskViewPolicy();
  const taskGateway = new AgentTaskGateway(deps.backlog.service, taskView);
  const sessions = new AgentSessionService(
    agents,
    limits,
    new CommandBanPolicy(),
    deps.bus,
    deps.notifier,
    deps.openProject,
    rollback,
    new ProtectedPathsGuard(deps.git),
    new GitGuardPolicy(),
    taskGateway,
    deps.agentCli,
  );
  const codeReview = new CodeReviewService({
    iterations: deps.iterations.repository,
    files: deps.projects.files,
    git: deps.git,
    sessions,
    rollback,
    backlog: deps.backlog.service,
    policy: new CodeReviewPolicy(),
  });
  const checks = new HumanCheckPolicy();
  const profiles = new AgentProfilePolicy();
  const acceptance = new AcceptanceService({
    iterations: deps.iterations.repository,
    files: deps.projects.files,
    backlog: deps.backlog.service,
    sessions,
    review: codeReview,
    reviewers: new CodeReviewPolicy(),
    policy: new AcceptancePolicy(),
    branches,
    taskView,
    git: deps.git,
    checks,
    profiles,
    notifier: deps.notifier,
    openProject: deps.openProject,
  });
  const prompts = new PromptRenderer(new ContentBriefPolicy(), deps.contentStats);
  const iterationRunner = new IterationRunner({
    iterations: deps.iterations.repository,
    files: deps.projects.files,
    git: deps.git,
    sessions,
    verification,
    rollback,
    prompts,
    profiles,
    outcomes: new IterationOutcomePolicy(),
    backlog: deps.backlog.service,
    taskView,
    taskBlock: new TaskBlockPolicy(),
    costs: new CostAnomalyPolicy(),
    durations: new DurationAnomalyPolicy(),
    backlogReview: new BacklogReviewPolicy(),
    completions,
    docs: new DocsUpkeepPolicy(),
    settings: deps.settings,
    notifier: deps.notifier,
    openProject: deps.openProject,
  });
  const pool = new WorktreePool(deps.git, deps.processes, deps.worktreesDir);
  const supervisor = new LoopSupervisor({
    projects: deps.projects.service,
    iterations: deps.iterations.repository,
    git: deps.git,
    rollback,
    engine: {
      projects: deps.projects.service,
      files: deps.projects.files,
      iterations: deps.iterations.repository,
      bus: deps.bus,
      clock: deps.clock,
      git: deps.git,
      agents,
      verification,
      iterationRunner,
      codeReview,
      acceptance,
      backlog: deps.backlog.service,
      journal: new RunJournalRepository(deps.dataSource),
      foreignLoops: new ProcessForeignLoopDetector(deps.processes),
      branches,
      budget: new RunBudgetPolicy(),
      settings: deps.settings,
      notifier: deps.notifier,
      sleepGuard: deps.sleepGuard,
      power: deps.power,
      schedule: new SchedulePolicy(),
      onRunFinished: deps.onRunFinished,
      openProject: deps.openProject,
      checks,
      parallel: {
        pool,
        environments: new SlotEnvironments(pool, deps.bus),
        scheduling: new SlotSchedulingPolicy(profiles),
        merges: {
          git: deps.git,
          backlog: deps.backlog.service,
          sessions,
          verification,
          profiles,
          prompts,
          files: deps.projects.files,
          bus: deps.bus,
          notifier: deps.notifier,
          openProject: deps.openProject,
        },
      },
    },
  });
  const review = new ReviewService(
    deps.projects.service,
    deps.iterations.repository,
    deps.git,
    () => supervisor,
    deps.clock,
    deps.backlog.service,
  );
  return { supervisor, agents, completions, review, taskGateway };
}

export type LoopModule = ReturnType<typeof createLoopModule>;
