import type {
  IterationCommit,
  IterationKind,
  IterationOutcome,
  IterationRecord,
  IterationReview,
} from '@shared/loop';

import { DomainError } from '../../../shared/domain-error';

export interface IterationStart {
  id: string;
  projectId: string;
  number: number;
  kind: IterationKind;
  task: string | null;
  model: string;
  effort: string;
  branch: string | null;
  startedAt: string;
}

// Размеры файлов памяти цикла на старте итерации: отчёт берёт всё, что дописано после них
export type FileMarks = Partial<Record<'decisions' | 'analysis' | 'blocked', number>>;

export interface FinishDetails {
  commits?: IterationCommit[];
  reason?: string;
  failedBranch?: string;
}

// Итерация цикла: сессия агента над задачей, её починки и итог. Итог ставится один раз
export class Iteration {
  private constructor(
    private state: IterationRecord,
    // Процесс текущей сессии агента: если приложение упадёт, при следующем запуске его надо добить
    private pid: number | null,
    private marks: FileMarks | null,
  ) {}

  public static start(input: IterationStart, marks: FileMarks): Iteration {
    return new Iteration(
      {
        ...input,
        finishedAt: null,
        outcome: 'running',
        fixAttempts: 0,
        commits: [],
        reason: null,
        failedBranch: null,
        costUsd: null,
        turns: null,
        review: null,
        agent: null,
      },
      null,
      marks,
    );
  }

  public static restore(
    record: IterationRecord,
    agentPid: number | null,
    marks: FileMarks | null,
  ): Iteration {
    return new Iteration({ ...record, commits: [...record.commits] }, agentPid, marks);
  }

  public get id(): string {
    return this.state.id;
  }

  public get projectId(): string {
    return this.state.projectId;
  }

  public get number(): number {
    return this.state.number;
  }

  public get isRunning(): boolean {
    return this.state.outcome === 'running';
  }

  public get fileMarks(): FileMarks | null {
    return this.marks;
  }

  public get agentPid(): number | null {
    return this.pid;
  }

  public get costUsd(): number {
    return this.state.costUsd ?? 0;
  }

  public snapshot(): IterationRecord {
    return { ...this.state, commits: [...this.state.commits] };
  }

  public workedBy(agent: string): void {
    this.state.agent = agent;
  }

  // Ревью можно поставить и пересмотреть в любой момент после итога; цикл его не ждёт
  public review(review: IterationReview): void {
    if (this.isRunning)
      throw new DomainError('iteration-running', 'Итерация ещё идёт: ревью — после итога');
    this.state.review = review;
  }

  public attachAgent(pid: number | null): void {
    this.pid = pid;
  }

  public addUsage(costUsd: number | null, turns: number | null): void {
    if (costUsd !== null) this.state.costUsd = (this.state.costUsd ?? 0) + costUsd;
    if (turns !== null) this.state.turns = (this.state.turns ?? 0) + turns;
  }

  public recordFixAttempt(): void {
    this.assertRunning();
    this.state.fixAttempts += 1;
  }

  public finish(
    outcome: Exclude<IterationOutcome, 'running'>,
    at: string,
    details: FinishDetails = {},
  ): void {
    this.assertRunning();
    this.state.outcome = outcome;
    this.state.finishedAt = at;
    this.state.commits = details.commits ?? [];
    this.state.reason = details.reason ?? null;
    this.state.failedBranch = details.failedBranch ?? null;
    this.pid = null;
  }

  private assertRunning(): void {
    if (!this.isRunning)
      throw new DomainError('iteration-finished', `Итерация ${this.state.number} уже завершена`);
  }
}
