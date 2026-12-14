import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { Iteration } from '../../iteration';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort } from '../../project';
import type { AcceptancePolicy, Handoff } from '../domain/polices/acceptance.policy';
import type { AgentProfile } from '../domain/polices/agent-profile.policy';
import type { CodeReviewPolicy } from '../domain/polices/code-review.policy';

import type { AgentSessionService } from './agent-session.service';
import type { CodeReviewService } from './code-review.service';
import { HANDOFF_FILE } from './prompt-renderer';
import { IterationAborted } from './run-context';
import type { RunContext } from './run-context';

export interface AcceptanceDeps {
  iterations: IterationRepositoryPort;
  files: LoopFilesPort;
  sessions: AgentSessionService;
  review: CodeReviewService;
  reviewers: CodeReviewPolicy;
  policy: AcceptancePolicy;
}

// Приёмка возможности, которую агент сдал файлом handoff.json: независимый приёмщик (очередь ревьюеров) проверяет
// слои, аспекты качества и критерии человека, при браузере — протыкивает интерфейс. Код он не меняет — тронутое
// откатывается. Недостающее встаёт задачами [acceptance] в начало бэклога; неудачей цикла приёмка не считается
export class AcceptanceService {
  public constructor(private readonly deps: AcceptanceDeps) {}

  // Сдача, если она есть и приёмка включена. Файл сдачи убирается сразу: одна сдача — одна приёмка
  public async takeHandoff(context: RunContext): Promise<Handoff | null> {
    const project = context.project;
    const path = join(project.loopDir, HANDOFF_FILE);
    const text = await readFile(path, 'utf8').catch(() => null);
    if (text === null) return null;
    await rm(path, { force: true });
    const workflow = project.config.workflow;
    if (workflow.delivery !== 'complete' || !workflow.acceptance.enabled) return null;
    const handoff = this.deps.policy.handoff(text);
    if (!handoff)
      await context.log('warn', `Сдача на приёмку неразборчива: ${HANDOFF_FILE} пропущен`);
    return handoff;
  }

  public async run(context: RunContext, handoff: Handoff): Promise<{ costUsd: number }> {
    const project = context.project;
    const heads = await this.deps.review.captureHeads(project);
    const number = (await this.deps.iterations.maxNumber(project.id)) + 1;
    const chain = this.deps.reviewers.reviewers(project.config);
    const reviewer = chain[0];
    if (!reviewer) throw new Error('В очереди нет агентов для приёмки');
    const { model, effort } = reviewer.models.plan;
    const browser = project.config.browser.mode !== 'never';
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
        kind: 'acceptance',
        task: `Приёмка: ${handoff.feature}`,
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
      `Итерация ${number}: приёмка «${handoff.feature}» · ${reviewer.provider}, ${model}, ${effort}${browser ? ', браузер' : ''}`,
    );
    const verdictPath = join(project.logsDir, `acceptance-${String(number).padStart(3, '0')}.json`);
    await rm(verdictPath, { force: true });
    const profile: AgentProfile = {
      mode: 'review',
      profile: 'plan',
      model,
      effort,
      chrome: browser,
      tagModels: [],
      task: null,
      tags: [],
    };
    try {
      const prompt = this.deps.policy.prompt({
        projectName: project.name,
        handoff,
        workflow: project.config.workflow,
        goals: project.config.goals,
        repos: project.config.repos
          .map(repo => `- ${repo.name}: ${relative(project.workDir, project.repoDir(repo)) || '.'}`)
          .join('\n'),
        browser,
        verdictPath,
      });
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
          reason: 'Цикл остановлен на лимите подписки во время приёмки',
        });
        await context.saveIteration(iteration);
        return { costUsd: iteration.costUsd };
      }
      await this.deps.review.undoReviewerEdits(context, heads, backlogBefore, number);
      const text = await readFile(verdictPath, 'utf8').catch(() => null);
      const verdict = text === null ? null : this.deps.policy.verdict(text);
      if (verdict === null) {
        iteration.finish('empty', context.now(), {
          reason: `Приёмщик не оставил разборчивого вердикта ${verdictPath}`,
        });
        await context.saveIteration(iteration);
        await context.log('warn', `Приёмка «${handoff.feature}» без вердикта`);
        return { costUsd: iteration.costUsd };
      }
      if (verdict.accepted) {
        iteration.finish('committed', context.now(), {
          reason: `Принято: ${verdict.checked || handoff.feature}`,
        });
        await context.saveIteration(iteration);
        await context.log('info', `Приёмка: «${handoff.feature}» принята`);
        return { costUsd: iteration.costUsd };
      }
      await this.deps.review.prependTasks(
        context,
        verdict.missing.map(gap => this.deps.policy.task(handoff.feature, gap)),
      );
      iteration.finish('backlog-updated', context.now(), {
        reason: `Не принято: недостающего ${verdict.missing.length}, задачи в начале бэклога`,
      });
      await context.saveIteration(iteration);
      await context.log(
        'warn',
        `Приёмка: «${handoff.feature}» возвращена, ${verdict.missing.length} задач [acceptance] первыми в бэклоге`,
      );
      return { costUsd: iteration.costUsd };
    } catch (error) {
      if (iteration.isRunning) {
        if (error instanceof IterationAborted)
          await this.deps.review.undoReviewerEdits(context, heads, backlogBefore, number);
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
}
