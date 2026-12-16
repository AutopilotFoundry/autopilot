import type {
  IterationCommit,
  IterationKind,
  IterationOutcome,
  IterationRecord,
  IterationReview,
  IterationUsage,
  IterationWork,
} from '@shared/loop';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';

// Токены одной сессии агента: итерация складывает их в свой расход
export type IterationSessionTokens = Omit<IterationUsage, 'sessions'>;

export interface IterationStart {
  id: string;
  projectId: string;
  number: number;
  kind: IterationKind;
  task: string | null;
  work: IterationWork | null;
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
        usage: null,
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
    if (this.isRunning) throw new DomainError('iteration-running', t('errors:iterationRunning'));
    this.state.review = review;
  }

  public attachAgent(pid: number | null): void {
    this.pid = pid;
  }

  public addUsage(
    costUsd: number | null,
    turns: number | null,
    tokens: IterationSessionTokens | null = null,
  ): void {
    if (costUsd !== null) this.state.costUsd = (this.state.costUsd ?? 0) + costUsd;
    if (turns !== null) this.state.turns = (this.state.turns ?? 0) + turns;
    if (tokens !== null) this.state.usage = Iteration.mergeTokens(this.state.usage, tokens);
  }

  // Сессии итерации складываются: модели по имени, пик контекста — наибольший из сессий
  private static mergeTokens(
    usage: IterationUsage | null,
    tokens: IterationSessionTokens,
  ): IterationUsage {
    const models = new Map((usage?.models ?? []).map(model => [model.model, model]));
    for (const model of tokens.models) {
      const current = models.get(model.model);
      models.set(
        model.model,
        current
          ? {
              model: model.model,
              inputTokens: current.inputTokens + model.inputTokens,
              outputTokens: current.outputTokens + model.outputTokens,
              cacheReadTokens: current.cacheReadTokens + model.cacheReadTokens,
              cacheWriteTokens: current.cacheWriteTokens + model.cacheWriteTokens,
              costUsd:
                current.costUsd === null && model.costUsd === null
                  ? null
                  : (current.costUsd ?? 0) + (model.costUsd ?? 0),
            }
          : model,
      );
    }
    const peaks = [usage?.peakContext ?? null, tokens.peakContext].filter(
      (peak): peak is number => peak !== null,
    );
    return {
      models: [...models.values()],
      peakContext: peaks.length > 0 ? Math.max(...peaks) : null,
      contextWindow: tokens.contextWindow ?? usage?.contextWindow ?? null,
      requests: (usage?.requests ?? 0) + tokens.requests,
      sessions: (usage?.sessions ?? 0) + 1,
    };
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
      throw new DomainError(
        'iteration-finished',
        t('errors:iterationFinished', { number: this.state.number }),
      );
  }
}
