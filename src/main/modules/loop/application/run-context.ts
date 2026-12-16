import type { LoopFileKey, LoopLogLine, LoopStatus, SteerMode } from '@shared/loop';

import type { Clock } from '../../../shared/clock';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { Iteration, IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project } from '../../project';
import type { LoopRun } from '../domain/loop-run.entity';

import type { SessionInbox } from './ports/agent-runner.port';
import { CheckBaselines } from './verification.service';

export interface SteerRequest {
  text: string;
  mode: SteerMode;
}

// Решение человека по проверке вместо проверяющего: засчитать или вернуть с замечанием
export interface CheckVerdict {
  pass: boolean;
  text: string;
}

// Ввод идущей сессии: агент с живым вводом подключает его, пока работает
export class LiveInbox implements SessionInbox {
  private send: ((text: string) => void) | null = null;

  public connect(send: ((text: string) => void) | null): void {
    this.send = send;
  }

  // false — сессия сообщения не принимает
  public deliver(text: string): boolean {
    if (this.send === null) return false;
    this.send(text);
    return true;
  }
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
  public constructor(message: string = t('journal:aborted.iteration')) {
    super(message);
    this.name = 'IterationAborted';
  }
}

export type PausePhase =
  | 'idle-pause'
  | 'fail-pause'
  | 'waiting-limit'
  | 'waiting-schedule'
  | 'waiting-power'
  | 'waiting-check';

export interface RunContextDeps {
  files: LoopFilesPort;
  iterations: IterationRepositoryPort;
  bus: EventBus;
  clock: Clock;
}

// Лимиты агентов на запуск: до какого момента агент (по ключу agentKey) считается упёршимся в лимит, сессии идут
// дальше по очереди. Ключ, а не место в очереди: у ревьюера своя очередь, а лимит у агента общий. Слоты параллельной
// работы делят один объект: лимит подписки общий у всех
export class AgentLimits {
  private readonly limitedUntil = new Map<string, number>();

  public limited(key: string): boolean {
    const until = this.limitedUntil.get(key);
    return until !== undefined && Date.now() < until;
  }

  // forMs null — до конца запуска или до сброса лимита у всей очереди
  public mark(key: string, forMs: number | null): void {
    this.limitedUntil.set(key, forMs === null ? Number.POSITIVE_INFINITY : Date.now() + forMs);
  }

  public clear(): void {
    this.limitedUntil.clear();
  }
}

// Номера итераций запуска. Слоты начинают итерации одновременно: номер выдаётся по очереди, а не по последнему в базе
export class IterationNumbers {
  private last: Promise<number> | null = null;

  public constructor(
    private readonly iterations: IterationRepositoryPort,
    private readonly projectId: string,
  ) {}

  public next(): Promise<number> {
    const previous = this.last ?? this.iterations.maxNumber(this.projectId);
    const next = previous.then(value => value + 1);
    // Сбой чтения базы не держит нумерацию: следующий запрос перечитает последний номер
    this.last = next.catch(() => this.iterations.maxNumber(this.projectId));
    return next;
  }
}

// Очередь слотов к живому приложению: сессии с браузером идут по одной, остальные ждут своей очереди по порядку.
// Ожидание обрывает сигнал стопа; занявший пишет в журнал, кто держит приложение
export class LiveAppLock {
  private tail: Promise<void> = Promise.resolve();
  private holderLabel: string | null = null;

  public get holder(): string | null {
    return this.holderLabel;
  }

  public async acquire(label: string, signal: AbortSignal): Promise<() => void> {
    let release = (): void => undefined;
    const mine = new Promise<void>(resolve => {
      release = resolve;
    });
    const previous = this.tail;
    this.tail = previous.then(() => mine);
    try {
      await waitOrAbort(previous, signal);
    } catch (error) {
      // Отказ от места в очереди: следующий пройдёт сразу за предыдущим
      void previous.then(release);
      throw error;
    }
    this.holderLabel = label;
    return () => {
      this.holderLabel = null;
      release();
    };
  }
}

function waitOrAbort(promise: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new RunAborted());
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(new RunAborted());
    signal.addEventListener('abort', onAbort, { once: true });
    void promise.then(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    });
  });
}

// Общее у контекстов одного запуска: при одном слоте контекст один, при параллельной работе у каждого слота свой
export interface SharedRun {
  limits: AgentLimits;
  numbers: IterationNumbers;
  // Состояние цикла для окна: у слота — общее состояние запуска со всеми слотами
  status: () => LoopStatus;
  // Подпись журнала: слот пишет «[слот 2] …»; пусто — без подписи
  logPrefix: string;
  // Очередь к живому приложению при параллельной работе; null — сессии с браузером не ждут друг друга
  live: LiveAppLock | null;
}

// Всё, что живёт ровно один запуск цикла (или один слот запуска): проект, состояние, сигнал стопа, планки проверок
// и журнал
export class RunContext {
  public readonly baselines: CheckBaselines;
  private readonly shared: SharedRun;
  private readonly hardStop = new AbortController();
  private pause: AbortController | null = null;
  // Стоп текущей итерации и общий сигнал «итерация или весь цикл», которым обрываются сессии и проверки
  private iterationStop: AbortController | null = null;
  private waitingLive = false;
  // Почему прервана итерация, если не человеком: мягкий стоп отменил итерацию, которая ещё ждала браузер
  private abortReason: string | null = null;
  private iterationSignal: AbortSignal | null = null;
  // Текущая сессия агента и поправка человека, ради которой её остановили
  private sessionStop: AbortController | null = null;
  private steerRequest: SteerRequest | null = null;
  // Ввод текущей сессии и как оформить в нём указание человека (у проверяющих — своим текстом)
  private inbox: LiveInbox | null = null;
  private formatSteer: (text: string) => string = text => text;
  // Решение человека по идущей проверке: сессия проверяющего остановлена ради него
  private verdict: CheckVerdict | null = null;

  public constructor(
    public project: Project,
    public readonly run: LoopRun,
    private readonly deps: RunContextDeps,
    shared: Partial<SharedRun> = {},
    baselines: CheckBaselines = new CheckBaselines(),
  ) {
    this.baselines = baselines;
    this.shared = {
      limits: shared.limits ?? new AgentLimits(),
      numbers: shared.numbers ?? new IterationNumbers(deps.iterations, project.id),
      status: shared.status ?? (() => run.snapshot()),
      logPrefix: shared.logPrefix ?? '',
      live: shared.live ?? null,
    };
  }

  // Занять живое приложение на сессию с браузером: при параллельной работе ждёт, пока его освободит другой слот.
  // Возвращает освобождение; без очереди — пустое
  // Место в очереди к живому приложению. Прерванная итерация уходит из очереди как прерванная (откат, без сбоя),
  // жёсткий стоп — как стоп запуска
  public async holdLiveApp(): Promise<() => void> {
    const live = this.shared.live;
    if (!live) return () => undefined;
    const label = this.shared.logPrefix || this.project.name;
    if (live.holder !== null)
      await this.log('info', t('journal:parallel.liveWait', { holder: live.holder }));
    this.waitingLive = true;
    try {
      return await live.acquire(label, this.signal);
    } catch (error) {
      this.throwIfAborted();
      throw error;
    } finally {
      this.waitingLive = false;
    }
  }

  // Итерация ещё ждёт живое приложение: агент не начинал, мягкий стоп может её отменить
  public get waitsForLiveApp(): boolean {
    return this.waitingLive;
  }

  public agentLimited(key: string): boolean {
    return this.shared.limits.limited(key);
  }

  public markAgentLimited(key: string, forMs: number | null): void {
    this.shared.limits.mark(key, forMs);
  }

  public clearAgentLimits(): void {
    this.shared.limits.clear();
  }

  public nextIterationNumber(): Promise<number> {
    return this.shared.numbers.next();
  }

  public get signal(): AbortSignal {
    return this.iterationSignal ?? this.hardStop.signal;
  }

  public beginIterationScope(): void {
    this.verdict = null;
    this.abortReason = null;
    this.iterationStop = new AbortController();
    this.iterationSignal = AbortSignal.any([this.hardStop.signal, this.iterationStop.signal]);
  }

  public endIterationScope(): void {
    this.iterationStop = null;
    this.iterationSignal = null;
  }

  // Сигнал одной сессии агента: её обрывают стоп цикла, стоп итерации и поправка человека
  // format — указание человека для живого ввода сессии
  public beginSession(format: (text: string) => string): { signal: AbortSignal; inbox: LiveInbox } {
    this.sessionStop = new AbortController();
    this.steerRequest = null;
    this.inbox = new LiveInbox();
    this.formatSteer = format;
    return { signal: AbortSignal.any([this.signal, this.sessionStop.signal]), inbox: this.inbox };
  }

  // Возвращает поправку, если сессию остановили ради неё
  public endSession(): SteerRequest | null {
    const steer = this.steerRequest;
    this.sessionStop = null;
    this.steerRequest = null;
    this.inbox = null;
    return steer;
  }

  // Поправка без отката доходит до агента с живым вводом сообщением в ту же сессию, не останавливая её; остальных
  // сессия останавливается и продолжается с указанием. false — сессия не идёт или уже останавливается
  public steer(request: SteerRequest): boolean {
    if (!this.sessionStop || this.sessionStop.signal.aborted) return false;
    if (request.mode === 'continue' && this.inbox?.deliver(this.formatSteer(request.text)))
      return true;
    this.steerRequest = request;
    this.sessionStop.abort();
    return true;
  }

  // Человек решил за проверяющего: его сессия останавливается, проверка получает это решение.
  // false — сессия не идёт или уже останавливается
  public decide(verdict: CheckVerdict): boolean {
    if (!this.sessionStop || this.sessionStop.signal.aborted) return false;
    this.verdict = verdict;
    this.sessionStop.abort();
    return true;
  }

  // Решение человека по проверке, если оно есть; забирается один раз
  public takeVerdict(): CheckVerdict | null {
    const verdict = this.verdict;
    this.verdict = null;
    return verdict;
  }

  public get verdictPending(): boolean {
    return this.verdict !== null;
  }

  // false — итерации сейчас нет: идёт пауза, замер планки или ожидание
  // reason — причина для итога итерации; без неё — прервал человек
  public abortIteration(reason: string | null = null): boolean {
    if (!this.iterationStop) return false;
    this.abortReason = reason;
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
    if (this.iterationStop?.signal.aborted)
      throw new IterationAborted(this.abortReason ?? t('journal:aborted.iteration'));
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
    const line: LoopLogLine = {
      at: this.now(),
      level,
      text: this.shared.logPrefix ? `${this.shared.logPrefix} ${text}` : text,
    };
    await this.deps.files.appendLog(this.project, line);
    this.deps.bus.publish({ type: 'log', projectId: this.project.id, line });
  }

  // Цикл сам переписал файлы цикла: открытые в окне файлы надо перечитать
  public publishFiles(keys: LoopFileKey[]): void {
    this.deps.bus.publish({ type: 'files', projectId: this.project.id, keys });
  }

  public publishMerges(): void {
    this.deps.bus.publish({ type: 'merges', projectId: this.project.id });
  }

  public publishNotes(): void {
    this.deps.bus.publish({ type: 'notes', projectId: this.project.id });
  }

  public publishStatus(): void {
    this.deps.bus.publish({ type: 'status', status: this.shared.status() });
  }

  public async saveIteration(iteration: Iteration): Promise<void> {
    await this.deps.iterations.save(iteration);
    this.deps.bus.publish({ type: 'iteration', iteration: iteration.snapshot() });
  }
}
