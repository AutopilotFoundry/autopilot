import type {
  LoopStatus,
  MergeAction,
  MergeEntryView,
  SteerMode,
  StopMode,
  StopSource,
} from '@shared/loop';
import { agentChain, taskAuthor } from '@shared/project-config';
import type { ReviewScopeKind } from '@shared/project-config';
import type { BacklogItemRecord } from '@shared/tasks';
import type { HumanCheckAction } from '@shared/tasks';

import type { Notifier, PowerSource, SleepGuard } from '../../../platform/desktop/desktop';
import type { GitClient } from '../../../platform/git/git.client';
import { DomainError } from '../../../shared/domain-error';
import { formatDate, t } from '../../../shared/i18n';
import type { BacklogService } from '../../backlog';
import type { Project, ProjectService, SlotProject } from '../../project';
import type { SettingsRepository } from '../../settings';
import { LoopRun } from '../domain/loop-run.entity';
import type { BranchPolicy } from '../domain/polices/branch.policy';
import type { HumanCheckPolicy } from '../domain/polices/human-check.policy';
import type { RunBudgetPolicy } from '../domain/polices/run-budget.policy';
import type { SchedulePolicy } from '../domain/polices/schedule.policy';
import type { SlotSchedulingPolicy } from '../domain/polices/slot-scheduling.policy';

import type { AcceptanceService } from './acceptance.service';
import type { CodeReviewService } from './code-review.service';
import type { IterationRunner } from './iteration-runner.service';
import { MergeQueue } from './parallel/merge-queue';
import type { MergeQueueDeps } from './parallel/merge-queue';
import { ParallelLoop } from './parallel/parallel-loop';
import type { SlotEnvironments } from './parallel/slot-environments';
import type { WorktreePool } from './parallel/worktree-pool';
import type { AgentRegistryPort } from './ports/agent-runner.port';
import type { ForeignLoopDetectorPort } from './ports/foreign-loop-detector.port';
import type { ActiveRun, RunJournalPort } from './ports/run-journal.port';
import { RunAborted, RunContext } from './run-context';
import type { RunContextDeps } from './run-context';
import type { VerificationService } from './verification.service';

// Как часто цикл, ждущий проверки человеком, смотрит, решил ли он: решение приходит кнопкой в любой момент
const CHECK_POLL_MS = 15_000;

export interface LoopEngineDeps extends RunContextDeps {
  projects: ProjectService;
  git: GitClient;
  agents: AgentRegistryPort;
  verification: VerificationService;
  iterationRunner: IterationRunner;
  codeReview: CodeReviewService;
  acceptance: AcceptanceService;
  backlog: BacklogService;
  journal: RunJournalPort;
  foreignLoops: ForeignLoopDetectorPort;
  branches: BranchPolicy;
  budget: RunBudgetPolicy;
  settings: SettingsRepository;
  notifier: Notifier;
  sleepGuard: SleepGuard;
  power: PowerSource;
  schedule: SchedulePolicy;
  // Параллельная работа: копии репозиториев, распределение задач по слотам и очередь слияния
  parallel: {
    pool: WorktreePool;
    environments: SlotEnvironments;
    scheduling: SlotSchedulingPolicy;
    merges: MergeQueueDeps;
  };
  checks: HumanCheckPolicy;
  // Конец запуска: бесплатная сводка в уведомлении
  onRunFinished: (projectId: string, startedAt: string) => void;
  openProject: (projectId: string) => void;
}

export interface StartOptions {
  // Запустить поверх незакоммиченных правок: агент доведёт их как прерванную задачу
  allowDirty: boolean;
  // Разовый запуск: одна сессия планирования, одно ревью или только очередь слияния (кнопка «Слить» при
  // остановленном цикле) и выход; null — обычный цикл
  once: 'plan' | 'review' | 'merge' | null;
  // Что ревьюит разовое ревью: новые коммиты или весь проект
  reviewScope: ReviewScopeKind;
  // Продолжение запуска, оборванного падением приложения: та же ветка, тот же расход
  resume: ActiveRun | null;
}

// Цикл одного проекта: держит состояние запуска и крутит итерации, пока его не остановят
export class LoopEngine {
  // Ожидание проверки человеком уже записано в журнал
  private checkWaitLogged = false;
  private readonly run: LoopRun;
  private context: RunContext | null = null;
  // Человек попросил ревью, пока цикл идёт: оно выполнится перед следующей итерацией
  private reviewRequested: ReviewScopeKind | null = null;
  // Ветка, в которой начался запуск: от неё растут ветки задач при taskBranchBase start
  private startBranch: string | null = null;
  // Ветки задач этого запуска: их отправляет в origin pushBranch
  private readonly taskBranches = new Set<string>();
  // Параллельная работа идущего запуска; null — обычный цикл или цикл стоит
  private parallel: ParallelLoop | null = null;
  // Очередь слияния живёт дольше запуска: ход веток и разрешения человека видны и после остановки
  private readonly mergeQueue: MergeQueue;

  public constructor(
    private readonly projectId: string,
    private readonly deps: LoopEngineDeps,
  ) {
    this.run = new LoopRun(projectId);
    this.mergeQueue = new MergeQueue(deps.parallel.merges);
  }

  public get status(): LoopStatus {
    return this.run.snapshot();
  }

  public get isActive(): boolean {
    return this.run.isActive;
  }

  public async start(options: StartOptions): Promise<LoopStatus> {
    const project = await this.deps.projects.get(this.projectId);
    await this.preflight(project, options);
    this.run.begin(this.deps.clock.now().toISOString(), options.resume);
    this.context = new RunContext(project, this.run, this.deps);
    this.context.publishStatus();
    void this.loop(this.context, options);
    return this.status;
  }

  // Стоп человека пишется в журнал с источником: иначе мягкий стоп не виден, и его последствия выглядят беспричинными
  public requestStop(mode: StopMode, source: StopSource): LoopStatus {
    if (!this.run.isActive || !this.context) return this.status;
    this.run.requestStop();
    void this.context.log(
      'warn',
      t(`journal:engine.stopBy.${mode}`, { source: t(`journal:engine.stopSource.${source}`) }),
    );
    if (this.parallel) {
      this.context.skipPause();
      if (mode === 'now') this.context.abort();
      this.parallel.stop(mode);
      if (mode !== 'soft') {
        this.run.enter('stopping');
        if (mode === 'revert') void this.context.log('warn', t('journal:engine.stoppingRevert'));
      }
      this.context.publishStatus();
      return this.status;
    }
    // Пауза и ожидание лимита не держат мягкий стоп: цикл выходит сразу
    this.context.skipPause();
    if (mode === 'now') {
      this.run.enter('stopping');
      this.context.abort();
    }
    // Откат итерации идёт обычным путём прерывания, а цикл после него не продолжается: стоп уже запрошен.
    // Если итерации нет (пауза, ожидание), откатывать нечего и это обычный стоп
    if (mode === 'revert' && this.context.abortIteration()) {
      this.run.enter('stopping');
      void this.context.log('warn', t('journal:engine.stoppingRevert'));
    }
    this.context.publishStatus();
    return this.status;
  }

  // Прервать только текущую итерацию: её правки откатятся, а цикл возьмёт следующую
  // slot — слот параллельной работы; null — единственный идущий
  public abortIteration(slot: number | null = null): LoopStatus {
    if (!this.run.isActive || !this.context) return this.status;
    const context = this.parallel ? this.parallel.slotContext(slot) : this.context;
    if (!context.abortIteration()) throw new DomainError('no-iteration', t('errors:noIteration'));
    void context.log('warn', t('journal:engine.iterationInterrupt'));
    return this.status;
  }

  // Выключить слот параллельной работы после его задачи или включить снова
  public setSlotPaused(slot: number, paused: boolean): LoopStatus {
    if (!this.run.isActive || !this.parallel)
      throw new DomainError('loop-stopped', t('errors:loopNotRunning'));
    this.parallel.setSlotPaused(slot, paused);
    return this.status;
  }

  // Копия слота идущего запуска; null — запуска нет или такого слота в нём нет
  public slotProject(slot: number): SlotProject | null {
    return this.run.isActive ? (this.parallel?.slotProject(slot) ?? null) : null;
  }

  // Поправка человека: текущая сессия агента останавливается и продолжается с указанием —
  // с правками итерации или после их отката, заново
  public steer(text: string, mode: SteerMode, slot: number | null = null): LoopStatus {
    if (!this.run.isActive || !this.context)
      throw new DomainError('loop-stopped', t('errors:loopNotRunning'));
    const context = this.parallel ? this.parallel.slotContext(slot) : this.context;
    // Починка чинит красную проверку: откатив правки, чинить было бы нечего
    if (mode === 'revert' && context.run.snapshot().phase !== 'working')
      throw new DomainError('steer-revert-phase', t('errors:steerRevertPhase'));
    if (!context.steer({ text, mode })) throw new DomainError('no-session', t('errors:noSession'));
    void context.log(
      'warn',
      t(mode === 'revert' ? 'journal:engine.steerRevert' : 'journal:engine.steer', {
        text: text.split('\n')[0] ?? '',
      }),
    );
    return this.status;
  }

  // Решение человека за проверяющего: техревью или приёмка продакт-менеджера засчитывается или возвращает задачу,
  // и цикл идёт дальше обычным путём — после техревью к продакт-менеджеру, после приёмки к следующему шагу
  public decideCheck(pass: boolean, text: string, slot: number | null = null): LoopStatus {
    if (!this.run.isActive || !this.context)
      throw new DomainError('loop-stopped', t('errors:loopNotRunning'));
    const context = this.parallel ? this.parallel.slotContext(slot) : this.context;
    const kind = context.run.snapshot().kind;
    if (kind !== 'review' && kind !== 'acceptance')
      throw new DomainError('no-check', t('errors:noCheck'));
    if (!context.decide({ pass, text })) throw new DomainError('no-session', t('errors:noSession'));
    return this.status;
  }

  // Ревью по кнопке в идущем цикле: встаёт перед следующей итерацией
  public requestReview(scope: ReviewScopeKind): LoopStatus {
    if (!this.run.isActive || !this.context)
      throw new DomainError('loop-stopped', t('errors:loopNotRunning'));
    this.reviewRequested = scope;
    void this.context.log('info', t('journal:engine.reviewRequested'));
    return this.status;
  }

  public cancelStop(): LoopStatus {
    this.run.cancelStop();
    this.context?.publishStatus();
    return this.status;
  }

  public skipPause(): LoopStatus {
    this.context?.skipPause();
    this.parallel?.skipPauses();
    return this.status;
  }

  // Очередь слияния параллельной работы: ход веток, пока цикл идёт, иначе состояние из бэклога
  public async merges(): Promise<MergeEntryView[]> {
    if (this.parallel) return this.parallel.merges();
    return this.mergeQueue.views(await this.deps.projects.get(this.projectId), this.run.branch);
  }

  // Решение человека по проверке задачи. Пока её ветка сливается, вернуть нельзя: слияние уже идёт. Возвращённая
  // задача уходит из очереди слияния и снова открыта
  public async resolveCheck(
    itemId: string,
    action: HumanCheckAction,
    comment: string,
  ): Promise<void> {
    const item = await this.deps.backlog.require(itemId);
    if (item.projectId !== this.projectId)
      throw new DomainError('check-missing', t('errors:checkMissing'));
    if (action === 'return' && this.parallel?.isMerging(itemId))
      throw new DomainError('check-merging', t('errors:checkMerging'));
    await this.deps.backlog.resolveCheck(
      itemId,
      action,
      comment,
      this.deps.clock.now().toISOString(),
    );
    if (action === 'return' && item.merge !== null) {
      this.mergeQueue.reset(itemId);
      this.deps.bus.publish({ type: 'merges', projectId: this.projectId });
    }
    // Цикл, ждущий проверки, сразу берёт открывшуюся работу, а не ждёт следующего опроса
    if (this.parallel) this.parallel.wake();
    else if (this.context && this.run.snapshot().phase === 'waiting-check')
      this.context.skipPause();
  }

  // Решение человека по ветке в очереди. Слить при остановленном цикле — разовый запуск только очереди слияния
  public async mergeAction(itemId: string, action: MergeAction): Promise<LoopStatus> {
    const item = await this.deps.backlog.require(itemId);
    if (item.projectId !== this.projectId || item.merge === null || item.merge === 'merged')
      throw new DomainError('merge-missing', t('errors:mergeMissing'));
    if (action === 'drop') {
      if (this.parallel && this.parallel.isMerging(itemId))
        throw new DomainError('merge-busy', t('errors:mergeBusy'));
      this.mergeQueue.reset(itemId);
      await this.deps.backlog.update(itemId, { merge: null });
      await this.deps.backlog.finish(
        itemId,
        'blocked',
        t('journal:merge.droppedReason', { branch: item.branch ?? '' }),
        null,
        this.deps.clock.now().toISOString(),
      );
      this.deps.bus.publish({ type: 'merges', projectId: this.projectId });
      return this.status;
    }
    if (action === 'retry') {
      this.mergeQueue.reset(itemId);
      await this.deps.backlog.update(itemId, { merge: 'pending' });
    }
    if (action === 'merge') this.mergeQueue.approve(itemId);
    this.deps.bus.publish({ type: 'merges', projectId: this.projectId });
    if (this.parallel) {
      this.parallel.wake();
      return this.status;
    }
    if (this.run.isActive) return this.status;
    return this.start({ allowDirty: true, once: 'merge', reviewScope: 'new', resume: null });
  }

  private async preflight(project: Project, options: StartOptions): Promise<void> {
    if (this.run.isActive) throw new DomainError('loop-active', t('errors:loopAlreadyRunning'));
    for (const repo of project.config.repos) {
      const dir = project.repoDir(repo);
      if (!(await this.deps.git.isRepo(dir)))
        throw new DomainError('repo-missing', t('errors:repoNotGit', { name: repo.name, dir }));
      if (
        !options.allowDirty &&
        options.once !== 'merge' &&
        (await this.deps.git.dirtyFiles(dir)).length > 0
      ) {
        throw new DomainError('repo-dirty', t('errors:repoDirty', { repo: repo.name }));
      }
    }
    const schedule = project.config.loop.schedule;
    if (schedule.enabled && schedule.days.length === 0)
      throw new DomainError('schedule-empty', t('errors:scheduleNoWeekday'));
    const foreign = await this.deps.foreignLoops.find(project.rootDir);
    if (foreign) throw new DomainError('foreign-loop', t('errors:foreignLoop', { foreign }));
    // Запасной агент, которого нет на машине, обнаружился бы только ночью на лимите: проверяем всю очередь сразу
    const runners = agentChain(project.config).map(setup => this.deps.agents.runnerFor(setup));
    const versions = await Promise.all(runners.map(runner => runner.version()));
    const missing = runners.filter((_, index) => !versions[index]).map(runner => runner.label);
    if (missing.length > 0) {
      throw new DomainError(
        'agent-missing',
        t('errors:agentMissing', { agents: missing.join(', ') }),
      );
    }
  }

  private async loop(context: RunContext, options: StartOptions): Promise<void> {
    let message: string | null = null;
    // Падение цикла пишется в журнал ошибкой, остальные причины остановки — сведением
    let crashed = false;
    let releaseSleep: (() => void) | null = null;
    try {
      await this.deps.files.ensureLayout(context.project);
      await this.prepareBranch(context, options.resume, options.once === 'merge');
      // Разовое планирование и ревью не продолжаются после падения: в журнал попадают только настоящие запуски
      if (options.once === null) await this.saveJournal(context);
      await context.log('info', t('journal:engine.measureBaselines'));
      for (const note of await this.deps.verification.measureBaselines(
        context.project,
        context.project.config.repos,
        context.baselines,
        context.signal,
      )) {
        await context.log('info', note);
      }
      await this.deps.iterationRunner.archiveFinished(context);

      // Параллельная работа: слоты в копиях репозиториев и очередь слияния вместо одного цикла в самих репозиториях
      const parallel =
        options.once === 'merge' ||
        (options.once === null && context.project.config.parallel.slots > 1);
      if (parallel) message = await this.runParallel(context, options.once === 'merge');

      while (!parallel && !this.run.stopRequested) {
        // Конфигурация и промпты перечитываются перед каждой итерацией: правки действуют без перезапуска
        context.project = await this.deps.projects.get(this.projectId);
        const settings = context.project.config.loop;
        // Запрет сна включается и снимается правкой настроек на ходу, как и остальное
        if (settings.preventSleep && !releaseSleep) releaseSleep = this.deps.sleepGuard.hold();
        if (!settings.preventSleep && releaseSleep) {
          releaseSleep();
          releaseSleep = null;
        }
        if (this.run.consecutiveFails >= settings.maxConsecutiveFails) {
          message = t('journal:engine.consecutiveFails', { count: settings.maxConsecutiveFails });
          break;
        }
        const exhausted = this.deps.budget.exhausted(this.run.spent, settings);
        if (exhausted) {
          message = exhausted;
          break;
        }
        if (!(await this.waitForWorkingConditions(context))) break;
        // Ревью — своя итерация между задачами: по кнопке, разовым запуском или когда набралось N итераций с коммитами
        const reviewScope: ReviewScopeKind | null =
          options.once === 'review'
            ? options.reviewScope
            : (this.reviewRequested ??
              (options.once === null && (await this.deps.codeReview.isDue(context.project))
                ? 'new'
                : null));
        if (reviewScope !== null) {
          this.reviewRequested = null;
          const review = await this.deps.codeReview.run(context, reviewScope);
          this.run.recordIteration(review.costUsd, false);
          if (options.once === 'review') break;
          await this.saveJournal(context);
          continue;
        }
        // Сверка документации — своя итерация между задачами, когда набралось N задач с коммитами после прошлой
        if (options.once === null && (await this.deps.iterationRunner.docsDue(context.project))) {
          const { decision, costUsd } = await this.deps.iterationRunner.run(context, 'docs', null);
          this.run.recordIteration(costUsd, decision?.countsAsFailure ?? false);
          await this.saveJournal(context);
          if (decision && decision.pauseMs > 0 && !this.run.stopRequested)
            await context.wait('fail-pause', decision.pauseMs);
          continue;
        }
        // Работа — первая открытая задача бэклога. Задачи ставит человек: на пустом бэклоге цикл не планирует сам
        const first =
          options.once === 'plan' ? null : await this.deps.backlog.firstOpen(context.project.id);
        // Проверка человеком: в режиме остановки цикл не берёт новой работы, пока есть непроверенные задачи; без
        // готовых задач ждёт проверки, а не планирует и не останавливается — решение человека может открыть работу
        if (options.once === null && (await this.waitForChecks(context, first !== null))) continue;
        const author = taskAuthor(context.project.config.workflow);
        if (options.once === null && !first && author === 'human') {
          // Задачи есть, но все ждут заблокированных предшественниц: так и сказать, а не «бэклог пуст»
          const { waiting } = await this.deps.backlog.ready(context.project.id);
          message =
            waiting > 0
              ? t('journal:parallel.backlogWaiting', { count: waiting })
              : t('journal:engine.backlogEmptyHuman');
          break;
        }
        // Новая задача: продакт-менеджер пишет требования и подзадачи до первой строки кода. Затем круг начинается
        // заново: отклонённая задача уходит в blocked, и для следующей снова решается, что делать
        if (first && this.deps.acceptance.needsSpec(context.project, first)) {
          const spec = await this.deps.acceptance.spec(context, first);
          this.run.recordIteration(spec.costUsd, !spec.decided);
          await this.saveJournal(context);
          continue;
        }
        const work = first
          ? await this.deps.backlog.current(context.project.id, context.now())
          : null;
        // Все подзадачи закрыты: задача идёт на приёмку или, если принимать некому, считается сделанной
        if (work && !work.subtask) {
          if (this.deps.acceptance.gates(context.project, work.item)) {
            const item = await this.enterTaskBranch(context, work.item);
            const accepted = await this.deps.acceptance.run(context, item);
            this.run.recordIteration(accepted.costUsd, !accepted.decided);
          } else {
            await this.deps.acceptance.complete(context, work.item, null);
          }
          await this.saveJournal(context);
          continue;
        }
        // Планирует продакт-менеджер, если задачи ставит он; пустое планирование — пауза, как у пустой итерации
        if (!work && author === 'pm') {
          const planned = await this.deps.acceptance.plan(context);
          this.run.recordIteration(planned.costUsd, planned.created === 0);
          if (options.once === 'plan') break;
          await this.saveJournal(context);
          if (planned.created === 0 && !this.run.stopRequested)
            await context.wait('idle-pause', settings.idlePauseMin * 60_000);
          continue;
        }
        if (work) {
          const item = await this.enterTaskBranch(context, work.item);
          await this.deps.acceptance.markStart(context, item);
        }
        const { decision, costUsd } = await this.deps.iterationRunner.run(
          context,
          options.once === 'plan' ? 'plan' : 'task',
          work,
        );
        this.run.recordIteration(costUsd, decision?.countsAsFailure ?? false);
        if (options.once === 'plan') break;
        await this.saveJournal(context);
        if (decision && decision.pauseMs > 0 && !this.run.stopRequested) {
          await context.log(
            'info',
            t('journal:engine.pause', { minutes: Math.round(decision.pauseMs / 60_000) }),
          );
          await context.wait(
            decision.outcome === 'empty' ? 'idle-pause' : 'fail-pause',
            decision.pauseMs,
          );
        }
      }
    } catch (error) {
      crashed = !(error instanceof RunAborted);
      message =
        error instanceof RunAborted
          ? t('journal:engine.stoppedNow')
          : t('journal:engine.crashed', {
              error: error instanceof Error ? error.message : String(error),
            });
    } finally {
      await this.pushBranch(context).catch((error: unknown) =>
        context.log(
          'error',
          t('journal:engine.pushFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        ),
      );
      releaseSleep?.();
      await this.deps.journal.remove(this.projectId);
      message ??= this.run.stopReason;
      this.run.end(message);
      this.context = null;
      await context.log(
        crashed ? 'error' : 'info',
        message ? t('journal:engine.finishedWith', { message }) : t('journal:engine.finished'),
      );
      context.publishStatus();
      const startedAt = this.run.snapshot().startedAt;
      if (startedAt && options.once === null) this.deps.onRunFinished(this.projectId, startedAt);
      if (this.deps.settings.get().notifyOnStop) {
        this.deps.notifier.notify(
          t('journal:engine.stoppedTitle', { project: context.project.name }),
          message ?? t('journal:engine.stoppedOnRequest'),
          () => this.deps.openProject(this.projectId),
        );
      }
    }
  }

  // Новая итерация начинается только в рабочем окне и, если так настроено, от сети.
  // false — пока ждали, человек остановил цикл
  private async waitForWorkingConditions(context: RunContext): Promise<boolean> {
    const POWER_POLL_MS = 60_000;
    for (;;) {
      if (this.run.stopRequested) return false;
      const settings = context.project.config.loop;
      const now = this.deps.clock.now();
      if (!this.deps.schedule.isOpen(settings.schedule, now)) {
        const opening = this.deps.schedule.nextOpening(settings.schedule, now);
        if (!opening) throw new DomainError('schedule-empty', t('errors:scheduleNoDay'));
        await context.log(
          'info',
          t('journal:engine.outsideSchedule', {
            at: formatDate(opening, { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
          }),
        );
        await context.wait('waiting-schedule', opening.getTime() - now.getTime());
        continue;
      }
      if (settings.pauseOnBattery && this.deps.power.onBattery()) {
        await context.wait('waiting-power', POWER_POLL_MS);
        continue;
      }
      return true;
    }
  }

  private async runParallel(context: RunContext, mergeOnly: boolean): Promise<string | null> {
    const target = this.run.branch;
    if (!target) throw new DomainError('parallel-branch', t('errors:parallelNoBranch'));
    const parallel = new ParallelLoop(
      context,
      target,
      {
        ...this.deps,
        budget: this.deps.budget,
        scheduling: this.deps.parallel.scheduling,
        pool: this.deps.parallel.pool,
        environments: this.deps.parallel.environments,
        merges: this.mergeQueue,
      },
      {
        workingConditions: slot => this.waitForWorkingConditions(slot),
        taskBranch: (item, dirs) =>
          this.freeTaskBranch(
            this.deps.branches.taskBranch(context.project.config.loop.git.taskBranchPattern, item),
            dirs,
          ),
        freeBranch: (name, dirs) => this.freeTaskBranch(name, dirs),
        takeReviewRequest: () => {
          const scope = this.reviewRequested;
          this.reviewRequested = null;
          return scope;
        },
        recordTaskBranch: branch => this.taskBranches.add(branch),
      },
    );
    this.parallel = parallel;
    try {
      return await parallel.execute(mergeOnly);
    } finally {
      this.parallel = null;
    }
  }

  private async prepareBranch(
    context: RunContext,
    resume: ActiveRun | null,
    mergeOnly: boolean,
  ): Promise<void> {
    const { project } = context;
    const repos = project.config.repos.map(repo => ({ repo, dir: project.repoDir(repo) }));
    if (resume?.branch) {
      // Продолжение после падения: возвращаемся в ветку запуска там, где она есть
      for (const { dir } of repos) {
        if (
          (await this.deps.git.currentBranch(dir)) !== resume.branch &&
          (await this.deps.git.branchExists(dir, resume.branch))
        ) {
          await this.deps.git.switchBranch(dir, resume.branch);
        }
      }
      this.run.onBranch(resume.branch);
      await context.log('info', t('journal:engine.resumed', { branch: resume.branch }));
      return;
    }
    // Только очередь слияния: ветки сливаются в ту, что выбрана в папке проекта, новая ветка запуска не нужна
    if (project.config.loop.branchMode !== 'run' || mergeOnly) {
      const first = repos[0];
      const branch = first ? await this.deps.git.currentBranch(first.dir) : null;
      this.run.onBranch(branch);
      this.startBranch = branch;
      await context.log(
        'info',
        branch
          ? t('journal:engine.currentBranchesNamed', { branch })
          : t('journal:engine.currentBranches'),
      );
      return;
    }
    const branch = await this.freeRunBranch(
      project.config.loop.branchPrefix,
      repos.map(({ dir }) => dir),
    );
    for (const { dir } of repos) await this.deps.git.createBranch(dir, branch);
    this.run.onBranch(branch);
    this.startBranch = branch;
    await context.log('info', t('journal:engine.runBranch', { branch }));
  }

  // Имя ветки, которого ещё нет ни в одном репозитории проекта
  private async freeRunBranch(prefix: string, dirs: string[]): Promise<string> {
    const now = this.deps.clock.now();
    for (let attempt = 1; ; attempt += 1) {
      const branch = this.deps.branches.runBranch(prefix, now, attempt);
      const taken = await Promise.all(dirs.map(dir => this.deps.git.branchExists(dir, branch)));
      if (!taken.includes(true)) return branch;
    }
  }

  // Ветка задачи: перед работой над задачей и её приёмкой цикл переключает на неё все репозитории. Новая ветка
  // растёт от текущей (ветки прошлой задачи) или от ветки начала запуска, по настройке; её начало — база приёмки.
  // Возвращает задачу с записанной веткой
  private async enterTaskBranch(
    context: RunContext,
    item: BacklogItemRecord,
  ): Promise<BacklogItemRecord> {
    const { project } = context;
    if (project.config.loop.branchMode !== 'task') return item;
    const git = project.config.loop.git;
    const repos = project.config.repos.map(repo => ({ repo, dir: project.repoDir(repo) }));
    const dirs = repos.map(({ dir }) => dir);
    const branch =
      item.branch ??
      (await this.freeTaskBranch(this.deps.branches.taskBranch(git.taskBranchPattern, item), dirs));
    const existing = await Promise.all(dirs.map(dir => this.deps.git.branchExists(dir, branch)));
    const fresh = !existing.includes(true);
    for (const [index, { dir }] of repos.entries()) {
      if ((await this.deps.git.currentBranch(dir)) === branch) continue;
      if (existing[index]) {
        await this.deps.git.switchBranch(dir, branch);
        continue;
      }
      const start = git.taskBranchBase === 'start' ? this.startBranch : null;
      if (
        start &&
        (await this.deps.git.currentBranch(dir)) !== start &&
        (await this.deps.git.branchExists(dir, start))
      )
        await this.deps.git.switchBranch(dir, start);
      await this.deps.git.createBranch(dir, branch);
    }
    this.run.onBranch(branch);
    this.taskBranches.add(branch);
    if (fresh) await context.log('info', t('journal:engine.taskBranch', { branch }));
    // Коммиты ещё не начатой задачи считаются от начала её ветки: приёмка смотрит только их. У начатой задачи база
    // остаётся прежней (ветки включили посреди задачи)
    const started = item.subtasks.some(subtask => subtask.status !== 'open');
    if (fresh && !started) {
      const heads = await Promise.all(
        repos.map(async ({ repo, dir }): Promise<[string, string]> => [
          repo.name,
          await this.deps.git.head(dir),
        ]),
      );
      return this.deps.backlog.update(item.id, { branch, bases: Object.fromEntries(heads) });
    }
    return item.branch === branch ? item : this.deps.backlog.update(item.id, { branch });
  }

  // Имя ветки задачи, которого ещё нет ни в одном репозитории: занятое другой задачей получает суффикс
  private async freeTaskBranch(name: string, dirs: string[]): Promise<string> {
    for (let attempt = 1; ; attempt += 1) {
      const branch = this.deps.branches.numbered(name, attempt);
      const taken = await Promise.all(dirs.map(dir => this.deps.git.branchExists(dir, branch)));
      if (!taken.includes(true)) return branch;
    }
  }

  // Отправка веток в origin по настройке: ветка запуска, ветки задач или обе; репозитории без origin и без ветки
  // пропускаются
  private async pushBranch(context: RunContext): Promise<void> {
    const loop = context.project.maybeConfig?.loop;
    if (!loop?.pushBranch) return;
    const tasks = loop.pushBranches === 'run' ? [] : [...this.taskBranches];
    // Только ветки задач — ветка запуска остаётся локальной; задач в запуске не было — уходит она, чтобы работа не пропала
    const withRun = loop.pushBranches !== 'tasks' || tasks.length === 0;
    const run = withRun && this.run.branch ? [this.run.branch] : [];
    const branches = [...new Set([...run, ...tasks])];
    for (const repo of context.project.config.repos) {
      const dir = context.project.repoDir(repo);
      if (!(await this.deps.git.hasRemote(dir, 'origin'))) continue;
      for (const branch of branches) {
        if (!(await this.deps.git.branchExists(dir, branch))) continue;
        await this.deps.git.push(dir, 'origin', branch);
        await context.log('info', t('journal:engine.branchPushed', { repo: repo.name, branch }));
      }
    }
  }

  // true — цикл подождал проверки и снова выбирает работу
  private async waitForChecks(context: RunContext, hasWork: boolean): Promise<boolean> {
    const settings = context.project.config.workflow.humanCheck;
    const awaiting = await this.deps.backlog.awaitingCheck(context.project.id);
    if (
      awaiting.length === 0 ||
      (hasWork && !this.deps.checks.holdsLoop(settings, awaiting.length))
    ) {
      this.checkWaitLogged = false;
      return false;
    }
    // Журнал говорит об ожидании один раз, а не на каждом опросе
    if (!this.checkWaitLogged)
      await context.log('info', t('journal:check.waiting', { count: awaiting.length }));
    this.checkWaitLogged = true;
    await context.wait('waiting-check', CHECK_POLL_MS);
    return true;
  }

  private async saveJournal(context: RunContext): Promise<void> {
    const status = this.run.snapshot();
    await this.deps.journal.save({
      projectId: this.projectId,
      branch: this.run.branch,
      startedAt: status.startedAt ?? context.now(),
      spending: this.run.spent,
    });
  }
}
