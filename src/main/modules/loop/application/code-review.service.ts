import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { FinishedOutcome, IterationWork } from '@shared/loop';
import type { CodeReviewSettings, ReviewScopeKind, TagModel } from '@shared/project-config';
import type { BacklogItemRecord } from '@shared/tasks';

import type { GitClient } from '../../../platform/git/git.client';
import { t } from '../../../shared/i18n';
import type { BacklogService } from '../../backlog';
import { Iteration } from '../../iteration';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project } from '../../project';
import type { AgentProfile } from '../domain/polices/agent-profile.policy';
import type {
  CodeReviewPolicy,
  RepoReviewRange,
  ReviewFinding,
} from '../domain/polices/code-review.policy';

import type { AgentSessionService } from './agent-session.service';
import type { RollbackService } from './rollback.service';
import { IterationAborted } from './run-context';
import type { RunContext } from './run-context';
import type { RepoHead } from './verification.service';

// Сколько недавних итераций просматривается, чтобы сосчитать итерации после прошлого ревью
const SCOPE_WINDOW = 200;

export interface CodeReviewDeps {
  iterations: IterationRepositoryPort;
  files: LoopFilesPort;
  git: GitClient;
  sessions: AgentSessionService;
  rollback: RollbackService;
  backlog: BacklogService;
  policy: CodeReviewPolicy;
}

// Независимое ревью работы цикла отдельной итерацией: ревьюер смотрит коммиты с прошлого ревью и пишет находки
// в JSON; код он не меняет — тронутое откатывается. Находки встают задачами [review] в начало бэклога.
// Итог ревью не считается неудачей цикла
export class CodeReviewService {
  public constructor(private readonly deps: CodeReviewDeps) {}

  public async isDue(project: Project): Promise<boolean> {
    if (!project.config.review.enabled) return false;
    const recent = await this.deps.iterations.list(project.id, SCOPE_WINDOW, null);
    return this.deps.policy.isDue(project.config.review, recent);
  }

  // new — по каждому репозиторию коммиты после отметки прошлого ревью; первое ревью — от ответвления текущей ветки
  // от основной; на самой основной ветке без отметки — весь репозиторий. project — весь проект целиком
  private async ranges(
    project: Project,
    heads: RepoHead[],
    scope: ReviewScopeKind,
  ): Promise<RepoReviewRange[]> {
    const marks = scope === 'new' ? await this.deps.files.readReviewMarks(project) : {};
    return Promise.all(
      heads.map(async entry => {
        if (scope === 'project') return this.wholeRange(entry);
        const since = await this.sinceReview(entry, marks[entry.repo.name]);
        return since ? this.rangeFrom(entry, since.base, since.label) : this.wholeRange(entry);
      }),
    );
  }

  // Код задачи на приёмке: по каждому репозиторию коммиты после прошлого круга техревью, а в первом круге — от
  // начала задачи. Репозиторий без такой отметки — как обычное ревью новых коммитов, но никогда не целиком:
  // ревью всего репозитория ради одной задачи слишком дорого, такой репозиторий пропускается.
  // advance — ревью закрывает всё непроверенное в репозитории, и отметку обычного ревью можно сдвинуть до HEAD
  public async featureRanges(
    project: Project,
    heads: RepoHead[],
    feature: Pick<BacklogItemRecord, 'bases' | 'reviewed'>,
  ): Promise<{ ranges: RepoReviewRange[]; advance: string[] }> {
    const marks = await this.deps.files.readReviewMarks(project);
    const entries = await Promise.all(
      heads.map(async (entry): Promise<{ range: RepoReviewRange; advance: boolean }> => {
        const name = entry.repo.name;
        const mark = marks[name];
        const own = feature.reviewed[name] ?? feature.bases[name];
        if (own && (await this.deps.git.isAncestor(entry.dir, own, entry.head))) {
          // Всё до начала диапазона уже проверено: отметкой обычного ревью или потому, что это ответвление ветки
          const checked = mark ?? (await this.sinceReview(entry, undefined))?.base;
          const label = feature.reviewed[name]
            ? t('review:base.afterRound')
            : t('review:base.fromStart');
          return {
            range: await this.rangeFrom(entry, own, label),
            advance:
              checked !== undefined && (await this.deps.git.isAncestor(entry.dir, own, checked)),
          };
        }
        const since = await this.sinceReview(entry, mark);
        if (!since)
          return {
            range: {
              ...this.wholeRange(entry),
              base: entry.head,
              baseLabel: t('review:base.inTask'),
            },
            advance: false,
          };
        return { range: await this.rangeFrom(entry, since.base, since.label), advance: true };
      }),
    );
    return {
      ranges: entries.map(entry => entry.range),
      advance: entries.filter(entry => entry.advance).map(entry => entry.range.name),
    };
  }

  // Откуда считать непроверенные коммиты репозитория: отметка прошлого ревью или ответвление от основной ветки
  private async sinceReview(
    entry: RepoHead,
    mark: string | undefined,
  ): Promise<{ base: string; label: string } | null> {
    if (mark && (await this.deps.git.isAncestor(entry.dir, mark, entry.head)))
      return { base: mark, label: t('review:base.afterReview') };
    const main = await this.deps.git.mainBranch(entry.dir);
    const current = await this.deps.git.currentBranch(entry.dir);
    const fork =
      main && current !== main ? await this.deps.git.mergeBase(entry.dir, entry.head, main) : null;
    return fork ? { base: fork, label: t('review:base.fromFork', { branch: main ?? '' }) } : null;
  }

  private wholeRange(entry: RepoHead): RepoReviewRange {
    return {
      name: entry.repo.name,
      dir: entry.dir,
      base: null,
      baseLabel: t('review:base.whole'),
      commits: [],
      truncated: false,
    };
  }

  private async rangeFrom(entry: RepoHead, base: string, label: string): Promise<RepoReviewRange> {
    const commits = await this.deps.git.commitsSince(entry.dir, base);
    const limit = this.deps.policy.maxCommits();
    return {
      name: entry.repo.name,
      dir: entry.dir,
      base,
      baseLabel: label,
      commits: commits.slice(-limit).reverse(),
      truncated: commits.length > limit,
    };
  }

  // Нечего смотреть: в каждом репозитории есть база и нет коммитов после неё
  public isEmpty(ranges: RepoReviewRange[]): boolean {
    return ranges.every(range => range.base !== null && range.commits.length === 0);
  }

  public async run(context: RunContext, scope: ReviewScopeKind): Promise<{ costUsd: number }> {
    const project = context.project;
    const heads = await this.captureHeads(project);
    const ranges = await this.ranges(project, heads, scope);
    if (this.isEmpty(ranges)) {
      await context.log('info', t('journal:codeReview.nothing'));
      return { costUsd: 0 };
    }
    const commitCount = ranges.reduce((sum, range) => sum + range.commits.length, 0);
    const title =
      scope === 'project' || ranges.some(range => range.base === null)
        ? commitCount > 0
          ? t('journal:codeReview.titleProjectCommits', { count: commitCount })
          : t('journal:codeReview.titleProject')
        : t('journal:codeReview.titleCommits', { count: commitCount });
    const { costUsd } = await this.session(
      context,
      { heads, ranges, title, focus: '' },
      async findings => {
        // Просмотренное отмечается: следующее ревью начнёт с этих коммитов
        await this.advanceMarks(
          project,
          heads,
          heads.map(entry => entry.repo.name),
        );
        const relevant = this.deps.policy.relevant(findings, project.config.review.minSeverity);
        if (relevant.length > 0) {
          // Находки — подзадачи одной задачи [review] первой в бэклоге: цикл исправит их по одной за итерацию
          const [item] = await this.deps.backlog.add(
            project.id,
            [this.deps.policy.item(title)],
            'top',
            'review',
            null,
            context.now(),
          );
          if (item)
            await this.deps.backlog.addSubtasks(
              item.id,
              relevant.map(finding => this.deps.policy.subtask(finding)),
              null,
              'review',
              null,
              context.now(),
            );
        }
        await context.log(
          relevant.length > 0 ? 'warn' : 'info',
          relevant.length > 0
            ? t('journal:codeReview.findings', { count: relevant.length })
            : t('journal:codeReview.clean'),
        );
        return {
          outcome: relevant.length > 0 ? 'backlog-updated' : 'committed',
          reason:
            relevant.length > 0
              ? t('journal:codeReview.findingsReason', {
                  count: relevant.length,
                  total: findings.length,
                })
              : findings.length > 0
                ? t('journal:codeReview.cleanReasonMinor', { count: findings.length })
                : t('journal:codeReview.cleanReason'),
        };
      },
    );
    return { costUsd };
  }

  // Отметка обычного ревью сдвигается до HEAD в перечисленных репозиториях, остальные отметки не трогаются
  public async advanceMarks(project: Project, heads: RepoHead[], repos: string[]): Promise<void> {
    if (repos.length === 0) return;
    const marks = await this.deps.files.readReviewMarks(project);
    for (const entry of heads)
      if (repos.includes(entry.repo.name)) marks[entry.repo.name] = entry.head;
    await this.deps.files.writeReviewMarks(project, marks);
  }

  // Итерация ревью: сессия ревьюера над диапазонами и его отчёт. settle решает, что делать с разборчивыми находками,
  // и даёт итог итерации. findings null — отчёта нет: цикл остановлен, сессия прервана или отчёт неразборчив
  public async session(
    context: RunContext,
    request: {
      heads: RepoHead[];
      ranges: RepoReviewRange[];
      title: string;
      focus: string;
      // Модели ревьюеров роли; без них — модели «Ревью кода»
      models?: TagModel[];
      // Порог и правила роли; без них — «Ревью кода»
      settings?: CodeReviewSettings;
      // Задача, которую проверяет техревью приёмки; у обычного ревью её нет
      work?: IterationWork;
    },
    settle: (findings: ReviewFinding[]) => Promise<{ outcome: FinishedOutcome; reason: string }>,
  ): Promise<{ costUsd: number; findings: ReviewFinding[] | null }> {
    const project = context.project;
    const { heads, ranges, title } = request;
    const number = await context.nextIterationNumber();
    const chain = this.deps.policy.reviewers(project.config, request.models);
    const reviewer = chain[0];
    if (!reviewer) throw new Error(t('journal:codeReview.noReviewers'));
    const { model, effort } = reviewer.models.plan;
    const [decisions, analysis] = await Promise.all(
      (['decisions', 'analysis'] as const).map(key => this.deps.files.length(project, key)),
    );
    const iteration = Iteration.start(
      {
        id: randomUUID(),
        projectId: project.id,
        number,
        kind: 'review',
        task: title,
        work: request.work ?? null,
        model,
        effort,
        branch: context.run.branch,
        startedAt: context.now(),
      },
      { decisions, analysis },
    );
    context.run.beginIteration(number, iteration.snapshot().task, 'review');
    context.beginIterationScope();
    await context.saveIteration(iteration);
    context.publishStatus();
    await context.log(
      'info',
      chain.length > 1
        ? t('journal:codeReview.startFallback', {
            number,
            title: title.toLowerCase(),
            provider: reviewer.provider,
            model,
            effort,
            fallbacks: chain
              .slice(1)
              .map(item => `${item.provider} ${item.models.plan.model}`)
              .join(', '),
          })
        : t('journal:codeReview.start', {
            number,
            title: title.toLowerCase(),
            provider: reviewer.provider,
            model,
            effort,
          }),
    );
    const findingsPath = join(project.logsDir, `review-${String(number).padStart(3, '0')}.json`);
    await rm(findingsPath, { force: true });
    const profile: AgentProfile = {
      mode: 'review',
      profile: 'plan',
      model,
      effort,
      chrome: false,
      tagModels: [],
      task: null,
      tags: [],
    };
    try {
      const prompt = this.deps.policy.prompt({
        projectName: project.name,
        ranges,
        settings: request.settings ?? project.config.review,
        findingsPath,
        goals: project.config.goals,
        focus: request.focus,
      });
      // Лимит ревьюера передаёт ревью следующему в очереди ревьюеров, каждый со своей моделью ревью
      const outcome = await this.deps.sessions.run(context, {
        iteration,
        profile,
        prompt,
        logPath: this.deps.files.iterationLogPath(project, number, ''),
        heads,
        chain,
      });
      if (outcome === 'stopped') {
        iteration.finish('interrupted', context.now(), {
          reason: t('journal:codeReview.limitStopped'),
        });
        await context.saveIteration(iteration);
        return { costUsd: iteration.costUsd, findings: null };
      }
      await this.undoReviewerEdits(context, heads, number);
      // Решение человека вместо отчёта: засчитано — без находок, возврат — его замечание важнейшей находкой
      const verdict = context.takeVerdict();
      const text = verdict ? null : await readFile(findingsPath, 'utf8').catch(() => null);
      const findings = verdict
        ? this.deps.policy.humanFindings(verdict)
        : text === null
          ? null
          : this.deps.policy.parse(text);
      if (verdict)
        await context.log(
          'info',
          t(verdict.pass ? 'journal:check.humanPassed' : 'journal:check.humanReturned', {
            title: title.toLowerCase(),
          }),
        );
      if (findings === null) {
        iteration.finish('empty', context.now(), {
          reason: t('journal:codeReview.noReportReason', { path: findingsPath }),
        });
        await context.saveIteration(iteration);
        await context.log('warn', t('journal:codeReview.noReport'));
        return { costUsd: iteration.costUsd, findings: null };
      }
      const settled = await settle(findings);
      iteration.finish(settled.outcome, context.now(), { reason: settled.reason });
      await context.saveIteration(iteration);
      return { costUsd: iteration.costUsd, findings };
    } catch (error) {
      if (iteration.isRunning) {
        if (error instanceof IterationAborted) await this.undoReviewerEdits(context, heads, number);
        iteration.finish('interrupted', context.now(), {
          reason: error instanceof Error ? error.message : String(error),
        });
        await context.saveIteration(iteration);
      }
      if (error instanceof IterationAborted) return { costUsd: iteration.costUsd, findings: null };
      throw error;
    } finally {
      context.endIterationScope();
    }
  }

  // Ревьюер не пишет код: коммиты уходят в ветку -failed-N-review, правки — в stash. Бэклог ему недоступен
  public async undoReviewerEdits(
    context: RunContext,
    heads: RepoHead[],
    number: number,
  ): Promise<void> {
    let touched = false;
    for (const entry of heads) {
      if (
        (await this.deps.git.head(entry.dir)) !== entry.head ||
        (await this.deps.git.dirtyFiles(entry.dir)).length > 0
      )
        touched = true;
    }
    if (!touched) return;
    const report = await this.deps.rollback.rollback(heads, context.run.branch, number, 'review');
    for (const note of report.notes) await context.log('warn', note);
    await context.log('warn', t('journal:codeReview.reverted'));
  }

  public async captureHeads(project: Project): Promise<RepoHead[]> {
    return Promise.all(
      project.config.repos.map(async repo => {
        const dir = project.repoDir(repo);
        return { repo, dir, head: await this.deps.git.head(dir) };
      }),
    );
  }
}
