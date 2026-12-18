import type { LoopEvent, MergeEntryView, SlotStatus, StopMode } from '@shared/loop';
import { taskAuthor } from '@shared/project-config';
import type { RepoConfig, ReviewScopeKind } from '@shared/project-config';
import type { BacklogItemRecord } from '@shared/tasks';

import type { GitClient } from '../../../../platform/git/git.client';
import { DomainError } from '../../../../shared/domain-error';
import type { EventBus } from '../../../../shared/event-bus';
import { t } from '../../../../shared/i18n';
import type { BacklogService } from '../../../backlog';
import type { Project, ProjectService, SlotProject } from '../../../project';
import { SlotRun } from '../../domain/loop-run.entity';
import type { LoopRun } from '../../domain/loop-run.entity';
import type { HumanCheckPolicy } from '../../domain/polices/human-check.policy';
import type { RunBudgetPolicy } from '../../domain/polices/run-budget.policy';
import type { BusySlot, SlotSchedulingPolicy } from '../../domain/polices/slot-scheduling.policy';
import type { AcceptanceService } from '../acceptance.service';
import type { CodeReviewService } from '../code-review.service';
import type { IterationRunner } from '../iteration-runner.service';
import { AgentLimits, IterationNumbers, LiveAppLock, RunAborted, RunContext } from '../run-context';
import type { RunContextDeps } from '../run-context';
import type { VerificationService } from '../verification.service';

import type { MergeQueue } from './merge-queue';
import type { SlotEnvironments } from './slot-environments';
import type { WorktreePool } from './worktree-pool';

// Как часто свободный слот сам перепроверяет бэклог, если его не разбудило событие
const IDLE_RECHECK_MS = 60_000;

export interface ParallelLoopDeps extends RunContextDeps {
  projects: ProjectService;
  git: GitClient;
  backlog: BacklogService;
  iterationRunner: IterationRunner;
  codeReview: CodeReviewService;
  acceptance: AcceptanceService;
  verification: VerificationService;
  budget: RunBudgetPolicy;
  scheduling: SlotSchedulingPolicy;
  checks: HumanCheckPolicy;
  pool: WorktreePool;
  environments: SlotEnvironments;
  merges: MergeQueue;
  bus: EventBus;
}

// Что движок даёт параллельному циклу: условия работы (расписание, питание) и имя ветки задачи
export interface ParallelHost {
  workingConditions: (context: RunContext) => Promise<boolean>;
  taskBranch: (item: BacklogItemRecord, dirs: string[]) => Promise<string>;
  // Свободное имя ветки: занятое получает номер
  freeBranch: (name: string, dirs: string[]) => Promise<string>;
  // Ревью по кнопке, запрошенное, пока цикл идёт; забирается один раз
  takeReviewRequest: () => ReviewScopeKind | null;
  // Ветка задачи слота: в конце запуска её отправляет в origin пуш веток, как и при одном слоте
  recordTaskBranch: (branch: string) => void;
}

// Работа слота: задача бэклога целиком (требования, подзадачи, приёмка) или одиночная работа без задачи — ревью,
// сверка документации, планирование. Одиночную ведёт только один слот за раз
type Job =
  | { kind: 'item'; item: BacklogItemRecord }
  | { kind: 'review'; scope: ReviewScopeKind }
  | { kind: 'docs' }
  | { kind: 'plan' }
  // Дозаправка: продакт-менеджер заводит задачи без браузера, пока готовые задачи ждут браузер. busy — задачи
  // в работе и ждущие браузера: новые не должны их трогать
  | { kind: 'refill'; busy: string[] };

interface Slot {
  number: number;
  run: SlotRun;
  context: RunContext;
  project: SlotProject;
  // Задача, которую слот ведёт до конца: она его, пока не сделана или не заблокирована
  item: BacklogItemRecord | null;
  job: Job['kind'] | null;
  // Выключен человеком: доводит свою задачу и новую работу не берёт, пока его не включат
  paused: boolean;
}

// Будильник свободных слотов и очереди слияния: новая задача, конец работы слота, слитая ветка, стоп
class Waker {
  private waiters: (() => void)[] = [];

  public wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const resolve of waiters) resolve();
  }

  public wait(ms: number): Promise<void> {
    return new Promise(resolve => {
      const timer = setTimeout(done, ms);
      function done(): void {
        clearTimeout(timer);
        resolve();
      }
      this.waiters.push(done);
    });
  }
}

// Параллельная работа: N слотов, каждый в своей копии репозиториев со своей задачей, и очередь слияния в своей
// копии. Слоты берут готовые задачи по порядку бэклога (порядок «после задачи X» соблюдается: задача ждёт, пока
// предшественница не слита), сделанная задача встаёт в очередь слияния. Лимиты, расход и неудачи подряд — общие
export class ParallelLoop {
  private readonly slots: Slot[] = [];
  private lane: { run: SlotRun; context: RunContext; project: SlotProject } | null = null;
  private readonly waker = new Waker();
  private readonly limits = new AgentLimits();
  // Ожидание проверки человеком уже записано в журнал
  private checkWaitLogged = false;
  // Очередь к живому приложению на весь запуск; null — настройка выключена
  private readonly live: LiveAppLock | null;
  private readonly numbers: IterationNumbers;
  // Взятие работы идёт по одному слоту: иначе два слота возьмут одну задачу
  private claiming: Promise<unknown> = Promise.resolve();
  private workersDone = false;
  private message: string | null = null;
  private crash: Error | null = null;
  // Ветка, которую очередь сливает сейчас
  private merging: string | null = null;
  // Дозаправок за запуск и пауза после пустой: продакт-менеджер не нашёл работы без браузера, и звать его снова
  // есть смысл, только когда какая-нибудь задача ушла со слота
  private refills = 0;
  private refillDry = false;

  public constructor(
    private readonly main: RunContext,
    private readonly target: string,
    private readonly deps: ParallelLoopDeps,
    private readonly host: ParallelHost,
  ) {
    this.numbers = new IterationNumbers(deps.iterations, main.project.id);
    this.live = main.project.config.parallel.liveAlone ? new LiveAppLock() : null;
  }

  private get run(): LoopRun {
    return this.main.run;
  }

  // mergeOnly — запуск только ради очереди слияния (кнопка «Слить» при остановленном цикле): слоты не работают,
  // очередь сливает всё, что может, и запуск заканчивается. Возвращает причину остановки
  public async execute(mergeOnly: boolean): Promise<string | null> {
    const project = this.main.project;
    const count = mergeOnly ? 0 : project.config.parallel.slots;
    const stopWaking = this.deps.bus.subscribe((event: LoopEvent) => {
      if ('projectId' in event && event.projectId === project.id && event.type !== 'log')
        if (event.type === 'backlog' || event.type === 'config' || event.type === 'merges')
          this.waker.wake();
    });
    try {
      await this.main.log(
        'info',
        mergeOnly
          ? t('journal:parallel.mergeOnly', { target: this.target })
          : t('journal:parallel.start', { slots: count, target: this.target }),
      );
      for (let number = 1; number <= count; number += 1) await this.openSlot(number);
      this.deps.environments.copiesChanged(project.id);
      this.lane = await this.openLane(count);
      this.run.enter('working');
      this.publish();
      const workers = this.slots.map(slot => this.work(slot));
      const lane = this.mergeLoop(mergeOnly);
      await Promise.all(workers);
      this.workersDone = true;
      this.waker.wake();
      await lane;
    } finally {
      stopWaking();
      for (const slot of this.slots) await this.stopEnvironment(slot);
      this.run.showSlots([]);
    }
    if (this.crash !== null) throw this.crash;
    return this.message;
  }

  // Стоп запуска: мягкий ждёт конца работы слотов, жёсткий обрывает всё, с откатом — откатывает итерации слотов.
  // Итерация, которая при мягком стопе ещё ждёт браузер, не начинается: агент ничего не сделал, её подзадача
  // остаётся в бэклоге
  public stop(mode: StopMode): void {
    for (const context of this.contexts()) {
      context.skipPause();
      if (mode === 'now') context.abort();
      if (mode === 'revert') context.abortIteration();
      else if (mode === 'soft' && context.waitsForLiveApp)
        context.abortIteration(t('journal:aborted.waitingBrowser'));
    }
    this.waker.wake();
  }

  // Слот, к которому обращается человек: названный или единственный за работой
  public slotContext(slot: number | null): RunContext {
    if (slot !== null) {
      const found = this.slots.find(entry => entry.number === slot);
      if (!found) throw new DomainError('slot-missing', t('errors:slotMissing', { slot }));
      return found.context;
    }
    const busy = this.slots.filter(entry => entry.job !== null);
    const only = busy.length === 1 ? busy[0] : undefined;
    if (!only) throw new DomainError('slot-ambiguous', t('errors:slotAmbiguous'));
    return only.context;
  }

  // Выключить слот после его задачи или включить снова; остальные слоты и очередь слияния работают дальше
  public setSlotPaused(slot: number, paused: boolean): void {
    const found = this.slots.find(entry => entry.number === slot);
    if (!found) throw new DomainError('slot-missing', t('errors:slotMissing', { slot }));
    found.paused = paused;
    void found.context.log(
      'info',
      t(paused ? 'journal:parallel.slotPaused' : 'journal:parallel.slotResumed', { slot }),
    );
    this.publish();
    this.waker.wake();
  }

  public merges(): Promise<MergeEntryView[]> {
    return this.deps.merges.views(this.main.project, this.target);
  }

  // Очередь или свободные слоты должны посмотреть снова: человек разрешил слияние или вернул ветку в очередь
  public wake(): void {
    this.waker.wake();
  }

  public skipPauses(): void {
    for (const context of this.contexts()) context.skipPause();
    this.waker.wake();
  }

  // Ветка сейчас в работе очереди: убрать её из очереди посреди перебазирования нельзя
  public isMerging(itemId: string): boolean {
    return this.merging === itemId;
  }

  private contexts(): RunContext[] {
    return [...this.slots.map(slot => slot.context), ...(this.lane ? [this.lane.context] : [])];
  }

  private async openSlot(number: number): Promise<void> {
    const run = new SlotRun(this.main.project.id, this.run);
    run.begin(this.main.now(), null);
    const { project, created } = await this.deps.pool.open(
      this.main.project,
      number,
      `slot-${number}`,
      this.target,
      this.deps.environments.leases(this.main.project.id, number),
    );
    const context = this.slotContext$(
      project,
      run,
      t('journal:parallel.slotPrefix', { slot: number }),
    );
    run.onBranch(null);
    if (created || project.config.parallel.setupWhen === 'task') await this.setup(context, project);
    const slot: Slot = {
      number,
      run,
      context,
      project,
      item: null,
      job: null,
      paused: false,
    };
    this.slots.push(slot);
  }

  private async openLane(
    slots: number,
  ): Promise<{ run: SlotRun; context: RunContext; project: SlotProject }> {
    const run = new SlotRun(this.main.project.id, this.run);
    run.begin(this.main.now(), null);
    const { project, created } = await this.deps.pool.open(
      this.main.project,
      slots + 1,
      'merge',
      this.target,
    );
    // Очередь проверяет по планкам основной ветки и после каждого слияния опускает их
    const context = new RunContext(
      project,
      run,
      this.deps,
      {
        limits: this.limits,
        numbers: this.numbers,
        live: this.live,
        status: () => this.status(),
        logPrefix: t('journal:parallel.mergePrefix'),
      },
      this.main.baselines,
    );
    if (created) await this.setup(context, project);
    return { run, context, project };
  }

  private slotContext$(project: SlotProject, run: SlotRun, prefix: string): RunContext {
    return new RunContext(
      project,
      run,
      this.deps,
      {
        limits: this.limits,
        numbers: this.numbers,
        live: this.live,
        status: () => this.status(),
        logPrefix: prefix,
      },
      this.main.baselines.clone(),
    );
  }

  private async setup(context: RunContext, project: SlotProject): Promise<void> {
    if (!project.config.parallel.setup.trim()) return;
    await context.log('info', t('journal:parallel.setup'));
    await this.deps.pool.setup(project, context.signal);
  }

  // Состояние запуска со всеми слотами
  private status() {
    this.publishSlots();
    return this.run.snapshot();
  }

  private publishSlots(): void {
    this.run.showSlots(
      this.slots.map((slot): SlotStatus => {
        const status = slot.run.snapshot();
        return {
          slot: slot.number,
          phase: slot.job === null ? 'idle-pause' : status.phase,
          iteration: slot.job === null ? null : status.iteration,
          task: slot.job === null ? null : status.task,
          kind: slot.job === null ? null : status.kind,
          itemId: slot.item?.id ?? null,
          branch: status.branch,
          resumeAt: status.resumeAt,
          activeTool: status.activeTool,
          ports: slot.project.portLeases,
          paused: slot.paused,
        };
      }),
    );
  }

  private publish(): void {
    this.main.publishStatus();
  }

  // Слот: берёт работу и делает её, пока запуск не остановят
  private async work(slot: Slot): Promise<void> {
    try {
      while (!this.run.stopRequested) {
        const project = await this.deps.projects.get(this.main.project.id);
        this.main.project = project;
        slot.context.project = this.rebind(slot, project);
        const settings = project.config.loop;
        if (this.run.consecutiveFails >= settings.maxConsecutiveFails) {
          this.finish(
            t('journal:engine.consecutiveFails', { count: settings.maxConsecutiveFails }),
          );
          break;
        }
        const exhausted = this.deps.budget.exhausted(this.run.spent, settings);
        if (exhausted) {
          this.finish(exhausted);
          break;
        }
        if (!(await this.host.workingConditions(slot.context))) break;
        // Выключенный слот без задачи окружение не держит; включённый поднимает его перед работой
        if (slot.paused && slot.item === null) await this.stopEnvironment(slot);
        else await this.startEnvironment(slot);
        const job = await this.claim(slot);
        if (job === 'stop') break;
        if (job === null) {
          this.publish();
          await this.waker.wait(IDLE_RECHECK_MS);
          continue;
        }
        try {
          await this.perform(slot, job);
        } finally {
          slot.job = null;
          slot.run.clearTools();
          this.publish();
          this.waker.wake();
        }
      }
    } catch (error) {
      this.crashed(error);
    }
  }

  // Сбой слота или очереди останавливает весь запуск, как падение обычного цикла. Ошибка, вызванная жёстким стопом
  // (оборванная команда, убитый процесс), — не сбой
  private crashed(error: unknown): void {
    if (error instanceof RunAborted || this.main.signal.aborted) return;
    this.crash ??= error instanceof Error ? error : new Error(String(error));
    this.run.requestStop();
    this.stop('soft');
  }

  // Проект, перечитанный перед работой, в копии слота
  private rebind(slot: Slot, project: Project): SlotProject {
    slot.project = slot.project.rebind(project);
    return slot.project;
  }

  private finish(message: string): void {
    this.message ??= message;
    this.run.requestStop(message);
    this.waker.wake();
  }

  // Какую работу взять слоту. null — сейчас нечего (ждать), stop — работы больше не будет и запуск заканчивается
  private claim(slot: Slot): Promise<Job | null | 'stop'> {
    const next = this.claiming.then(() => this.choose(slot));
    this.claiming = next.catch(() => undefined);
    return next;
  }

  private async choose(slot: Slot): Promise<Job | null | 'stop'> {
    const project = this.main.project;
    // Своя задача — до конца, пока она открыта
    if (slot.item) {
      const item = await this.deps.backlog.get(slot.item.id);
      if (item?.status === 'open') return this.take(slot, { kind: 'item', item });
      await this.release(slot, item);
    }
    // Выключенный слот свою задачу довёл: новой не берёт
    if (slot.paused) return null;
    // Занятые слоты: идёт работа или за слотом закреплена задача (между её шагами работы нет, но задача его)
    const others = this.slots.filter(
      entry => entry !== slot && (entry.job !== null || entry.item !== null),
    );
    // Ревью, сверка документации и планирование идут по одному: другой слот уже занят такой работой — ждём задач
    const loneRunning = others.some(entry => entry.job !== null && entry.job !== 'item');
    if (!loneRunning) {
      const requested = this.host.takeReviewRequest();
      if (requested !== null) return this.take(slot, { kind: 'review', scope: requested });
      if (await this.deps.codeReview.isDue(project))
        return this.take(slot, { kind: 'review', scope: 'new' });
      if (await this.deps.iterationRunner.docsDue(project))
        return this.take(slot, { kind: 'docs' });
    }
    // Проверка человеком в режиме остановки: пока есть непроверенные задачи, новых не брать
    const awaiting = (await this.deps.backlog.awaitingCheck(project.id)).length;
    if (this.deps.checks.holdsLoop(project.config.workflow.humanCheck, awaiting)) {
      // Журнал говорит об ожидании один раз, а не каждому свободному слоту
      if (!this.checkWaitLogged)
        await this.main.log('info', t('journal:check.waiting', { count: awaiting }));
      this.checkWaitLogged = true;
      return null;
    }
    this.checkWaitLogged = false;
    const { items: ready } = await this.deps.backlog.ready(project.id);
    const busy: BusySlot[] = others.map(entry => ({
      itemId: entry.item?.id ?? null,
      tags: entry.item?.tags ?? [],
    }));
    // Браузер занят: его держит сессия другого слота или слот с задачей, которой он нужен
    const browserHeld =
      this.live !== null &&
      (this.live.holder !== null ||
        busy.some(entry => this.deps.scheduling.holdsBrowser(entry, project.config)));
    const picked = this.deps.scheduling.pick(ready, busy, project.config, browserHeld);
    if (picked) return this.take(slot, { kind: 'item', item: picked });
    if (picked === null) {
      if (loneRunning || !this.refillDue(ready, busy, browserHeld)) return null;
      this.refills += 1;
      const titles = [
        ...others.flatMap(entry => (entry.item ? [entry.item.title] : [])),
        ...ready.map(item => item.title),
      ];
      return this.take(slot, { kind: 'refill', busy: [...new Set(titles)] });
    }
    // Готовых задач нет. Пока другие слоты работают, очередь сливает или человек проверяет, работа может появиться
    if (others.length > 0 || awaiting > 0 || (await this.deps.merges.hasWork(project))) return null;
    const author = taskAuthor(project.config.workflow);
    if (author === 'human') {
      const waiting = await this.deps.backlog.ready(project.id);
      this.finish(
        waiting.waiting > 0
          ? t('journal:parallel.backlogWaiting', { count: waiting.waiting })
          : t('journal:engine.backlogEmptyHuman'),
      );
      return 'stop';
    }
    if (loneRunning) return null;
    return this.take(slot, { kind: 'plan' });
  }

  // Звать ли продакт-менеджера за задачами без браузера: настройка включена, задачи заводит он, лимит запуска
  // не выбран, прошлая дозаправка не была пустой и все готовые задачи ждут браузер
  private refillDue(ready: BacklogItemRecord[], busy: BusySlot[], browserHeld: boolean): boolean {
    const config = this.main.project.config;
    return (
      config.parallel.refill &&
      taskAuthor(config.workflow) === 'pm' &&
      !this.refillDry &&
      this.refills < config.parallel.refillMax &&
      this.deps.scheduling.waitsForBrowser(ready, busy, config, browserHeld)
    );
  }

  private take(slot: Slot, job: Job): Job {
    slot.job = job.kind;
    if (job.kind === 'item') slot.item = job.item;
    return job;
  }

  // Задача ушла со слота: сделана — встаёт в очередь слияния, заблокирована — ветка остаётся как есть
  private async release(slot: Slot, item: BacklogItemRecord | null): Promise<void> {
    slot.item = null;
    // Расклад задач поменялся: пустая дозаправка больше не повод не звать продакт-менеджера
    this.refillDry = false;
    // Поднятое окружение живёт весь запуск на портах слота: между задачами его не трогать
    if (!this.environmentUp(slot)) await this.freePorts(slot);
    await this.detach(slot);
    if (item?.status === 'done' && item.merge === null) {
      await this.deps.backlog.update(item.id, { merge: 'pending' });
      await slot.context.log('info', t('journal:parallel.queued', { title: item.title }));
      this.main.publishMerges();
    }
  }

  private environmentUp(slot: Slot): boolean {
    return this.deps.environments.isUp(this.main.project.id, slot.number);
  }

  // Окружение слота поднимается один раз и живёт, пока слот работает; погашенное человеком посреди запуска
  // поднимается снова перед следующей работой слота. Наполовину поднятое реестр гасит сам
  private async startEnvironment(slot: Slot): Promise<void> {
    if (this.environmentUp(slot) || !slot.project.config.parallel.start.trim()) return;
    await slot.context.log('info', t('journal:parallel.envStart'));
    await this.deps.environments.start(slot.project, false, slot.context.signal);
  }

  // Конец запуска или выключенный слот: окружение гасится своей командой, затем порты слота освобождаются от
  // оставшихся серверов. Окружение, поднятое человеком, живёт дальше вместе с его серверами
  private async stopEnvironment(slot: Slot): Promise<void> {
    if (this.deps.environments.isHeld(this.main.project.id, slot.number)) return;
    if (this.environmentUp(slot)) {
      await slot.context.log('info', t('journal:parallel.envStop'));
      const failed = await this.deps.environments.stop(this.main.project.id, slot.number);
      if (failed)
        await slot.context.log(
          'warn',
          t('journal:parallel.envStopFailed', { code: String(failed.code), output: failed.output }),
        );
    }
    await this.freePorts(slot);
  }

  // Копия слота запуска: окружение, которое человек поднимает посреди запуска, встаёт на её порты
  public slotProject(number: number): SlotProject | null {
    return this.slots.find(slot => slot.number === number)?.project ?? null;
  }

  // Серверы, которые агент слота оставил на его портах, гасятся, когда задача слота закончена и в конце запуска:
  // иначе порт занят, и следующая задача получает другой
  private async freePorts(slot: Slot): Promise<void> {
    const stopped = await this.deps.pool.freePorts(slot.project);
    if (stopped > 0)
      await slot.context.log('info', t('journal:parallel.portsFreed', { count: stopped }));
  }

  private async perform(slot: Slot, job: Job): Promise<void> {
    const context = slot.context;
    switch (job.kind) {
      case 'item':
        await this.performItem(slot, job.item);
        return;
      case 'review': {
        await this.detach(slot);
        const review = await this.deps.codeReview.run(context, job.scope);
        this.run.recordIteration(review.costUsd, false);
        return;
      }
      case 'docs': {
        await this.detach(slot);
        const { decision, costUsd } = await this.deps.iterationRunner.run(context, 'docs', null);
        this.run.recordIteration(costUsd, decision?.countsAsFailure ?? false);
        await this.captureLoose(slot, 'docs', t('journal:parallel.docsTitle'));
        if (decision && decision.pauseMs > 0 && !this.run.stopRequested)
          await context.wait('fail-pause', decision.pauseMs);
        return;
      }
      case 'refill': {
        await this.detach(slot);
        await context.log('info', t('journal:parallel.refill', { count: job.busy.length }));
        const planned = await this.deps.acceptance.plan(context, { busy: job.busy });
        // Пустая дозаправка — не неудача: браузерные задачи просто ждут своей очереди
        this.run.recordIteration(planned.costUsd, false);
        if (planned.created === 0) this.refillDry = true;
        await this.captureLoose(slot, 'plan', t('journal:parallel.planTitle'));
        return;
      }
      case 'plan': {
        await this.detach(slot);
        const project = context.project;
        if (taskAuthor(project.config.workflow) === 'pm') {
          const planned = await this.deps.acceptance.plan(context);
          this.run.recordIteration(planned.costUsd, planned.created === 0);
          if (planned.created === 0 && !this.run.stopRequested)
            await context.wait('idle-pause', project.config.loop.idlePauseMin * 60_000);
        } else {
          const { decision, costUsd } = await this.deps.iterationRunner.run(context, 'task', null);
          this.run.recordIteration(costUsd, decision?.countsAsFailure ?? false);
          if (decision && decision.pauseMs > 0 && !this.run.stopRequested)
            await context.wait(
              decision.outcome === 'empty' ? 'idle-pause' : 'fail-pause',
              decision.pauseMs,
            );
        }
        await this.captureLoose(slot, 'plan', t('journal:parallel.planTitle'));
        return;
      }
    }
  }

  // Шаг задачи в слоте — тот же, что в обычном цикле: требования, подзадача или приёмка. Подзадача не завелась —
  // задача уходит человеку, а не крутится в слоте впустую
  private async performItem(slot: Slot, claimed: BacklogItemRecord): Promise<void> {
    const context = slot.context;
    const project = context.project;
    if (this.deps.acceptance.needsSpec(project, claimed) && claimed.branch === null) {
      // Требования новой задачи пишутся до её ветки, на копии без ветки по свежей основной: так ветку называет
      // продакт-менеджер, а не транслит названия
      await this.detach(slot);
      const spec = await this.deps.acceptance.spec(context, claimed);
      this.run.recordIteration(spec.costUsd, !spec.decided);
      const after = await this.deps.backlog.get(claimed.id);
      if (after?.status !== 'open') await this.release(slot, after);
      return;
    }
    const item = await this.enterItem(slot, claimed);
    if (this.deps.acceptance.needsSpec(project, item)) {
      const spec = await this.deps.acceptance.spec(context, item);
      this.run.recordIteration(spec.costUsd, !spec.decided);
    } else {
      const work = await this.deps.backlog.workOf(item, context.now());
      if (!work) {
        await this.deps.backlog.finish(
          item.id,
          'blocked',
          t('journal:parallel.noWork'),
          null,
          context.now(),
        );
        await this.release(slot, null);
        return;
      }
      if (!work.subtask) {
        if (this.deps.acceptance.gates(project, work.item)) {
          const accepted = await this.deps.acceptance.run(context, work.item);
          this.run.recordIteration(accepted.costUsd, !accepted.decided);
        } else {
          await this.deps.acceptance.complete(context, work.item, null);
        }
      } else {
        await this.deps.acceptance.markStart(context, work.item);
        const { decision, costUsd } = await this.deps.iterationRunner.run(context, 'task', work);
        this.run.recordIteration(costUsd, decision?.countsAsFailure ?? false);
        if (decision && decision.pauseMs > 0 && !this.run.stopRequested)
          await context.wait(
            decision.outcome === 'empty' ? 'idle-pause' : 'fail-pause',
            decision.pauseMs,
          );
      }
    }
    const after = await this.deps.backlog.get(item.id);
    if (after?.status !== 'open') await this.release(slot, after);
  }

  // Копия слота встаёт на ветку задачи: существующую (задачу начали раньше) или новую от свежей основной ветки.
  // Начало новой ветки — база приёмки задачи. Возвращает задачу с записанной веткой
  private async enterItem(slot: Slot, item: BacklogItemRecord): Promise<BacklogItemRecord> {
    const project = this.main.project;
    const repos = project.config.repos;
    const branch =
      item.branch ??
      (await this.host.taskBranch(
        item,
        repos.map(repo => project.sourceDir(repo)),
      ));
    const heads: [string, string][] = [];
    let fresh = true;
    for (const repo of repos) {
      const copy = slot.project.repoDir(repo);
      const source = project.sourceDir(repo);
      if ((await this.deps.git.currentBranch(copy)) !== branch) {
        await this.clean(slot, copy);
        if (await this.deps.git.branchExists(source, branch)) {
          fresh = false;
          await this.deps.git.switchBranch(copy, branch);
        } else {
          await this.deps.git.checkoutNewBranch(copy, branch, this.target);
        }
      } else {
        fresh = false;
      }
      heads.push([repo.name, await this.deps.git.head(copy)]);
    }
    slot.run.onBranch(branch);
    this.host.recordTaskBranch(branch);
    const started = item.subtasks.some(subtask => subtask.status !== 'open');
    const updated =
      fresh && !started
        ? await this.deps.backlog.update(item.id, { branch, bases: Object.fromEntries(heads) })
        : item.branch === branch
          ? item
          : await this.deps.backlog.update(item.id, { branch });
    if (fresh) {
      // Новая задача меряется от планок основной ветки, какой она стала после слияний
      if (this.lane) slot.context.baselines.replaceWith(this.lane.context.baselines);
      await slot.context.log(
        'info',
        t('journal:parallel.itemBranch', { title: item.title, branch }),
      );
    }
    slot.item = updated;
    return updated;
  }

  // Копия слота без ветки на свежей основной: для работы без задачи и после ухода задачи. Ветка задачи освобождается,
  // и очередь слияния может её передвинуть
  private async detach(slot: Slot): Promise<void> {
    for (const repo of this.main.project.config.repos) {
      const copy = slot.project.repoDir(repo);
      await this.clean(slot, copy);
      await this.deps.git.checkoutDetached(copy, this.target);
    }
    slot.run.onBranch(null);
  }

  // Правки, оставшиеся в копии (не должны быть: итерация откатывается), не теряются — уходят в stash
  private async clean(slot: Slot, copy: string): Promise<void> {
    if ((await this.deps.git.dirtyFiles(copy)).length === 0) return;
    await this.deps.git.stash(
      copy,
      t('journal:parallel.leftoversStash', { name: `slot-${slot.number}` }),
    );
    await slot.context.log('warn', t('journal:parallel.stashed', { dir: copy }));
  }

  // Коммиты работы без задачи (сверка документации поправила файлы): ветка и сделанная задача в очереди слияния
  private async captureLoose(slot: Slot, kind: 'docs' | 'plan', title: string): Promise<void> {
    const project = this.main.project;
    const moved: string[] = [];
    for (const repo of project.config.repos) {
      const copy = slot.project.repoDir(repo);
      const target = await this.deps.git.resolve(copy, this.target);
      if (target !== null && (await this.deps.git.head(copy)) !== target) moved.push(copy);
    }
    if (moved.length === 0) return;
    const branch = await this.host.freeBranch(
      `${project.config.loop.branchPrefix}/${kind}`,
      project.config.repos.map(repo => project.sourceDir(repo)),
    );
    for (const repo of project.config.repos)
      await this.deps.git.pointBranch(slot.project.repoDir(repo), branch, 'HEAD');
    await this.deps.backlog.addMerge(project.id, title, branch, slot.context.now());
    await slot.context.log('info', t('journal:parallel.looseQueued', { title, branch }));
    await this.detach(slot);
    this.main.publishMerges();
  }

  // Очередь слияния: ветки по одной, пока идут слоты или есть что сливать
  private async mergeLoop(mergeOnly: boolean): Promise<void> {
    const lane = this.lane;
    if (!lane) return;
    try {
      for (;;) {
        if (this.main.signal.aborted) return;
        const project = await this.deps.projects.get(this.main.project.id);
        lane.project = lane.project.rebind(project);
        lane.context.project = lane.project;
        const item = await this.deps.merges.next(project);
        if (item) {
          this.merging = item.id;
          const merged = await this.deps.merges
            .process(lane.context, lane.project, item, this.target, (costUsd, failed) =>
              this.run.recordIteration(costUsd, failed),
            )
            .finally(() => {
              this.merging = null;
            });
          if (merged !== null) await this.afterMerge(lane.context, lane.project, merged);
          this.waker.wake();
          continue;
        }
        // Нечего сливать: очередь ждёт новых веток, пока слоты работают; при мягком стопе — пока они сдадут работу
        if (this.workersDone || mergeOnly) return;
        await this.waker.wait(IDLE_RECHECK_MS);
      }
    } catch (error) {
      this.crashed(error);
    }
  }

  // После слияния планки храповиков опускаются по новой основной ветке, а слоты получают их для следующих задач
  private async afterMerge(
    context: RunContext,
    lane: SlotProject,
    moved: RepoConfig[],
  ): Promise<void> {
    for (const repo of lane.config.repos)
      await this.deps.git.checkoutDetached(lane.repoDir(repo), this.target);
    const measured = moved.filter(repo => repo.checks.some(check => check.kind !== 'command'));
    if (measured.length > 0)
      await this.deps.verification.measureBaselines(
        lane,
        measured,
        context.baselines,
        context.signal,
      );
  }
}
