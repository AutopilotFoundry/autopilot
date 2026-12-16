import type { LoopFileKey, LoopLogLine, SteerMode } from '@shared/loop';

import type { Clock } from '../../../shared/clock';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { Iteration, IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project } from '../../project';
import type { LoopRun } from '../domain/loop-run.entity';

import { CheckBaselines } from './verification.service';

export interface SteerRequest {
  text: string;
  mode: SteerMode;
}

// Жёсткий стоп обрывает сессию агента и проверки. Итерация получает итог «оборвано», правки остаются на месте
export class RunAborted extends Error {
  public constructor() {
    super(t('journal:aborted.run'));
    this.name = 'RunAborted';
  }
}

// Человек прервал одну итерацию: её правки откатываются, цикл идёт дальше
export class IterationAborted extends Error {
  public constructor() {
    super(t('journal:aborted.iteration'));
    this.name = 'IterationAborted';
  }
}

export type PausePhase =
  'idle-pause' | 'fail-pause' | 'waiting-limit' | 'waiting-schedule' | 'waiting-power';

export interface RunContextDeps {
  files: LoopFilesPort;
  iterations: IterationRepositoryPort;
  bus: EventBus;
  clock: Clock;
}

// Всё, что живёт ровно один запуск цикла: проект, состояние, сигнал стопа, планки проверок и журнал
export class RunContext {
  public readonly baselines = new CheckBaselines();
  private readonly hardStop = new AbortController();
  private pause: AbortController | null = null;
  // Стоп текущей итерации и общий сигнал «итерация или весь цикл», которым обрываются сессии и проверки
  private iterationStop: AbortController | null = null;
  private iterationSignal: AbortSignal | null = null;
  // Текущая сессия агента и поправка человека, ради которой её остановили
  private sessionStop: AbortController | null = null;
  private steerRequest: SteerRequest | null = null;

  public constructor(
    public project: Project,
    public readonly run: LoopRun,
    private readonly deps: RunContextDeps,
  ) {}

  // До какого момента агент (по ключу agentKey) считается упёршимся в лимит: сессии идут дальше по очереди.
  // Ключ, а не место в очереди: у ревьюера своя очередь, а лимит у агента общий
  private readonly limitedUntil = new Map<string, number>();

  public agentLimited(key: string): boolean {
    const until = this.limitedUntil.get(key);
    return until !== undefined && Date.now() < until;
  }

  // forMs null — до конца запуска или до сброса лимита у всей очереди
  public markAgentLimited(key: string, forMs: number | null): void {
    this.limitedUntil.set(key, forMs === null ? Number.POSITIVE_INFINITY : Date.now() + forMs);
  }

  public clearAgentLimits(): void {
    this.limitedUntil.clear();
  }

  public get signal(): AbortSignal {
    return this.iterationSignal ?? this.hardStop.signal;
  }

  public beginIterationScope(): void {
    this.iterationStop = new AbortController();
    this.iterationSignal = AbortSignal.any([this.hardStop.signal, this.iterationStop.signal]);
  }

  public endIterationScope(): void {
    this.iterationStop = null;
    this.iterationSignal = null;
  }

  // Сигнал одной сессии агента: её обрывают стоп цикла, стоп итерации и поправка человека
  public beginSession(): AbortSignal {
    this.sessionStop = new AbortController();
    this.steerRequest = null;
    return AbortSignal.any([this.signal, this.sessionStop.signal]);
  }

  // Возвращает поправку, если сессию остановили ради неё
  public endSession(): SteerRequest | null {
    const steer = this.steerRequest;
    this.sessionStop = null;
    this.steerRequest = null;
    return steer;
  }

  // false — сессия сейчас не идёт или уже останавливается ради другой поправки
  public steer(request: SteerRequest): boolean {
    if (!this.sessionStop || this.sessionStop.signal.aborted) return false;
    this.steerRequest = request;
    this.sessionStop.abort();
    return true;
  }

  // false — итерации сейчас нет: идёт пауза, замер планки или ожидание
  public abortIteration(): boolean {
    if (!this.iterationStop) return false;
    this.iterationStop.abort();
    // Ожидание лимита внутри итерации тоже прерывается
    this.pause?.abort();
    return true;
  }

  public now(): string {
    return this.deps.clock.now().toISOString();
  }

  public abort(): void {
    this.hardStop.abort();
    this.pause?.abort();
  }

  public skipPause(): void {
    this.pause?.abort();
  }

  // Жёсткий стоп важнее прерывания итерации: если нажаты оба, останавливается весь цикл
  public throwIfAborted(): void {
    if (this.hardStop.signal.aborted) throw new RunAborted();
    if (this.iterationStop?.signal.aborted) throw new IterationAborted();
  }

  // Пауза прерывается мягким стопом, жёстким стопом и кнопкой «Пропустить паузу»
  public async wait(phase: PausePhase, ms: number): Promise<void> {
    const pause = new AbortController();
    this.pause = pause;
    this.run.enter(phase, new Date(this.deps.clock.now().getTime() + ms).toISOString());
    this.publishStatus();
    try {
      await this.deps.clock.sleep(ms, AbortSignal.any([pause.signal, this.hardStop.signal]));
    } finally {
      this.pause = null;
    }
    this.throwIfAborted();
    this.run.enter('working');
    this.publishStatus();
  }

  public async log(level: LoopLogLine['level'], text: string): Promise<void> {
    const line: LoopLogLine = { at: this.now(), level, text };
    await this.deps.files.appendLog(this.project, line);
    this.deps.bus.publish({ type: 'log', projectId: this.project.id, line });
  }

  // Цикл сам переписал файлы цикла: открытые в окне файлы надо перечитать
  public publishFiles(keys: LoopFileKey[]): void {
    this.deps.bus.publish({ type: 'files', projectId: this.project.id, keys });
  }

  public publishNotes(): void {
    this.deps.bus.publish({ type: 'notes', projectId: this.project.id });
  }

  public publishStatus(): void {
    this.deps.bus.publish({ type: 'status', status: this.run.snapshot() });
  }

  public async saveIteration(iteration: Iteration): Promise<void> {
    await this.deps.iterations.save(iteration);
    this.deps.bus.publish({ type: 'iteration', iteration: iteration.snapshot() });
  }
}
