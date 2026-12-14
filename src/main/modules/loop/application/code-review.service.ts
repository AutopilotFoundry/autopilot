import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { joinBacklog, segmentBacklog } from '@shared/backlog';
import type { BacklogSegment } from '@shared/backlog';
import { agentChain, agentKey } from '@shared/project-config';

import type { GitClient } from '../../../platform/git/git.client';
import { Iteration } from '../../iteration';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project } from '../../project';
import type { AgentProfile } from '../domain/polices/agent-profile.policy';
import type { CodeReviewPolicy, ReviewScope } from '../domain/polices/code-review.policy';

import type { AgentSessionService } from './agent-session.service';
import type { RollbackService } from './rollback.service';
import { IterationAborted } from './run-context';
import type { RunContext } from './run-context';
import type { RepoHead } from './verification.service';

// Сколько недавних итераций просматривается в поисках прошлого ревью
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

  public async scope(project: Project): Promise<ReviewScope> {
    return this.deps.policy.scope(await this.deps.iterations.list(project.id, SCOPE_WINDOW, null));
  }

  public async isDue(project: Project): Promise<boolean> {
    if (!project.config.review.enabled) return false;
    return this.deps.policy.isDue(project.config.review, await this.scope(project));
  }

  public async run(context: RunContext): Promise<{ costUsd: number }> {
    const project = context.project;
    const scope = await this.scope(project);
    const number = (await this.deps.iterations.maxNumber(project.id)) + 1;
    const reviewer = this.deps.policy.reviewer(project.config);
    const { model, effort } = reviewer.models.plan;
    const heads = await this.captureHeads(project);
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
        task: `Ревью ${scope.commits.length} коммитов`,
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
      `Итерация ${number}: ревью ${scope.commits.length} коммитов из ${scope.iterations} итераций · ${reviewer.provider}, ${model}, ${effort}`,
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
        scope,
        settings: project.config.review,
        repos: project.config.repos.map(repo => ({ name: repo.name, dir: project.repoDir(repo) })),
        findingsPath,
        goals: project.config.goals,
      });
      // Лимит ревьюера передаёт ревью остальным агентам очереди проекта
      const chain = [
        reviewer,
        ...agentChain(project.config).filter(setup => agentKey(setup) !== agentKey(reviewer)),
      ];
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
