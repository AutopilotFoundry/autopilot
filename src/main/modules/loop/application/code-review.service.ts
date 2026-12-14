import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { joinBacklog, segmentBacklog } from '@shared/backlog';
import type { BacklogSegment } from '@shared/backlog';
import type { ReviewScopeKind } from '@shared/project-config';

import type { GitClient } from '../../../platform/git/git.client';
import { Iteration } from '../../iteration';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project } from '../../project';
import type { AgentProfile } from '../domain/polices/agent-profile.policy';
import type { CodeReviewPolicy, RepoReviewRange } from '../domain/polices/code-review.policy';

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
        const whole = {
          name: entry.repo.name,
          dir: entry.dir,
          base: null,
          baseLabel: 'весь репозиторий',
          commits: [],
          truncated: false,
        };
        if (scope === 'project') return whole;
        const mark = marks[entry.repo.name];
        let base: string | null = null;
        let baseLabel = '';
        if (mark && (await this.deps.git.isAncestor(entry.dir, mark, entry.head))) {
          base = mark;
          baseLabel = 'после прошлого ревью';
        } else {
          const main = await this.deps.git.mainBranch(entry.dir);
          const current = await this.deps.git.currentBranch(entry.dir);
          const fork =
            main && current !== main
              ? await this.deps.git.mergeBase(entry.dir, entry.head, main)
              : null;
          if (fork) {
            base = fork;
            baseLabel = `от ответвления от ${main ?? ''}`;
          }
        }
        if (base === null) return whole;
        const commits = await this.deps.git.commitsSince(entry.dir, base);
        const limit = this.deps.policy.maxCommits();
        return {
          name: entry.repo.name,
          dir: entry.dir,
          base,
          baseLabel,
          commits: commits.slice(-limit).reverse(),
          truncated: commits.length > limit,
        };
      }),
    );
  }

  public async run(context: RunContext, scope: ReviewScopeKind): Promise<{ costUsd: number }> {
    const project = context.project;
    const heads = await this.captureHeads(project);
    const ranges = await this.ranges(project, heads, scope);
    if (ranges.every(range => range.base !== null && range.commits.length === 0)) {
      await context.log('info', 'Ревью: новых коммитов после прошлого ревью нет, проверять нечего');
      return { costUsd: 0 };
    }
    const number = (await this.deps.iterations.maxNumber(project.id)) + 1;
    const chain = this.deps.policy.reviewers(project.config);
    const reviewer = chain[0];
    if (!reviewer) throw new Error('В очереди нет агентов для ревью');
    const { model, effort } = reviewer.models.plan;
    const commitCount = ranges.reduce((sum, range) => sum + range.commits.length, 0);
    const title =
      scope === 'project' || ranges.some(range => range.base === null)
        ? `Ревью проекта${commitCount > 0 ? ` и ${commitCount} новых коммитов` : ''}`
        : `Ревью ${commitCount} новых коммитов`;
    const backlogBefore = (await this.deps.files.read(project, 'backlog')).content;
    const [decisions, analysis, blocked] = await Promise.all(
      (['decisions', 'analysis', 'blocked'] as const).map(key =>
        this.deps.files.length(project, key),
      ),
    );
    const iteration = Iteration.start(
      {
        id: randomUUID(),
        projectId: project.id,
        number,
        kind: 'review',
        task: title,
        model,
        effort,
        branch: context.run.branch,
        startedAt: context.now(),
      },
      { decisions, analysis, blocked },
    );
    context.run.beginIteration(number, iteration.snapshot().task);
    context.beginIterationScope();
    await context.saveIteration(iteration);
    context.publishStatus();
    await context.log(
      'info',
      `Итерация ${number}: ${title.toLowerCase()} · ${reviewer.provider}, ${model}, ${effort}${
        chain.length > 1
          ? `; при лимите — ${chain
              .slice(1)
              .map(item => `${item.provider} ${item.models.plan.model}`)
              .join(', ')}`
          : ''
      }`,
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
        settings: project.config.review,
        findingsPath,
        goals: project.config.goals,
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
          reason: 'Цикл остановлен на лимите подписки во время ревью',
        });
        await context.saveIteration(iteration);
        return { costUsd: iteration.costUsd };
      }
      await this.undoReviewerEdits(context, heads, backlogBefore, number);
      const text = await readFile(findingsPath, 'utf8').catch(() => null);
      const findings = text === null ? null : this.deps.policy.parse(text);
      if (findings === null) {
        iteration.finish('empty', context.now(), {
          reason: `Ревьюер не оставил разборчивого отчёта ${findingsPath}`,
        });
        await context.saveIteration(iteration);
        await context.log('warn', 'Ревью без отчёта: находки не получены');
        return { costUsd: iteration.costUsd };
      }
      // Просмотренное отмечается: следующее ревью начнёт с этих коммитов
      await this.deps.files.writeReviewMarks(
        project,
        Object.fromEntries(heads.map(entry => [entry.repo.name, entry.head])),
      );
      const relevant = this.deps.policy.relevant(findings, project.config.review.minSeverity);
      if (relevant.length > 0)
        await this.prependTasks(
          context,
          relevant.map(f => this.deps.policy.task(f)),
        );
      iteration.finish(relevant.length > 0 ? 'backlog-updated' : 'committed', context.now(), {
        reason:
          relevant.length > 0
            ? `Находок ревью: ${relevant.length} из ${findings.length}, задачи в начале бэклога`
            : `Ревью чистое${findings.length > 0 ? `: ${findings.length} мелких замечаний ниже порога` : ''}`,
      });
      await context.saveIteration(iteration);
      await context.log(
        relevant.length > 0 ? 'warn' : 'info',
        relevant.length > 0
          ? `Ревью: ${relevant.length} находок поставлены задачами [review] первыми в бэклог`
          : 'Ревью: замечаний для исправления нет',
      );
      return { costUsd: iteration.costUsd };
    } catch (error) {
      if (iteration.isRunning) {
        if (error instanceof IterationAborted)
          await this.undoReviewerEdits(context, heads, backlogBefore, number);
        iteration.finish('interrupted', context.now(), {
          reason: error instanceof Error ? error.message : String(error),
        });
        await context.saveIteration(iteration);
      }
      if (error instanceof IterationAborted) return { costUsd: iteration.costUsd };
      throw error;
    } finally {
      context.endIterationScope();
    }
  }

  // Ревьюер не пишет код: коммиты уходят в ветку -failed-N-review, правки — в stash, бэклог возвращается
  private async undoReviewerEdits(
    context: RunContext,
    heads: RepoHead[],
    backlogBefore: string,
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
    if (touched) {
      const report = await this.deps.rollback.rollback(heads, context.run.branch, number, 'review');
      for (const note of report.notes) await context.log('warn', note);
      await context.log('warn', 'Ревьюер менял код: правки откатены, ревью только сообщает');
    }
    const backlog = (await this.deps.files.read(context.project, 'backlog')).content;
    if (backlog !== backlogBefore) {
      await this.deps.files.write(context.project, 'backlog', backlogBefore);
      context.publishFiles(['backlog']);
    }
  }

  // Находки встают перед первой задачей бэклога в порядке важности: цикл исправит их первыми
  private async prependTasks(
    context: RunContext,
    tasks: { title: string; body: string; tags: string[] }[],
  ): Promise<void> {
    const current = (await this.deps.files.read(context.project, 'backlog')).content;
    const segments = segmentBacklog(current);
    const added: BacklogSegment[] = tasks.map(task => ({
      kind: 'task',
      task: { line: -1, mark: 'open', title: task.title, body: task.body, tags: task.tags },
    }));
    const first = segments.findIndex(segment => segment.kind === 'task');
    const next =
      first === -1
        ? [...segments, ...added]
        : [...segments.slice(0, first), ...added, ...segments.slice(first)];
    await this.deps.files.write(context.project, 'backlog', joinBacklog(next));
    context.publishFiles(['backlog']);
  }

  private async captureHeads(project: Project): Promise<RepoHead[]> {
    return Promise.all(
      project.config.repos.map(async repo => {
        const dir = project.repoDir(repo);
        return { repo, dir, head: await this.deps.git.head(dir) };
      }),
    );
  }
}
