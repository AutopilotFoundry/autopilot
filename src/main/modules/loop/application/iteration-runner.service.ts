import { randomUUID } from 'node:crypto';
import { join, relative } from 'node:path';

import { AUTOPILOT_TRAILER } from '@shared/brand';
import { ATTACHMENTS_DIR, attachmentsText } from '@shared/loop';
import type { AgentNote, IterationCommit } from '@shared/loop';
import { focusPrompt, TASK_FOCUS_KINDS, taskAuthor } from '@shared/project-config';

import type { Notifier } from '../../../platform/desktop/desktop';
import type { GitClient } from '../../../platform/git/git.client';
import { t } from '../../../shared/i18n';
import type { BacklogService, CurrentWork } from '../../backlog';
import { Iteration } from '../../iteration';
import type { IterationRepositoryPort } from '../../iteration';
import { ARCHIVE_DIR } from '../../project';
import type { LoopFilesPort, Project } from '../../project';
import type { SettingsRepository } from '../../settings';
import type {
  AgentProfilePolicy,
  SessionMode,
  SessionTask,
} from '../domain/polices/agent-profile.policy';
import type { AgentTaskViewPolicy } from '../domain/polices/agent-task-view.policy';
import type { BacklogReviewPolicy } from '../domain/polices/backlog-review.policy';
import type { CostAnomalyPolicy } from '../domain/polices/cost-anomaly.policy';
import type { DocsUpkeepPolicy } from '../domain/polices/docs-upkeep.policy';
import type { DurationAnomalyPolicy } from '../domain/polices/duration-anomaly.policy';
import type {
  IterationOutcomePolicy,
  OutcomeDecision,
} from '../domain/polices/iteration-outcome.policy';
import type { TaskBlockPolicy } from '../domain/polices/task-block.policy';

import type { AgentCompletionService } from './agent-completion.service';
import type { AgentSessionService } from './agent-session.service';
import {
  attachmentsAddendum,
  docsUpkeepPrompt,
  focusAddendum,
  gitRulesAddendum,
  memoryArchiveAddendum,
  notesAddendum,
  planOnlyAddendum,
  protectedPathsAddendum,
  taskSizingAddendum,
  workflowAddendum,
} from './prompt-renderer';
import type { PromptRenderer } from './prompt-renderer';
import type { RollbackService } from './rollback.service';
import { IterationAborted, RunAborted } from './run-context';
import type { RunContext } from './run-context';
import type { RepoHead, VerificationResult, VerificationService } from './verification.service';

// Сколько последних заблокированных задач видит проверка новых задач бэклога
const BLOCKED_FOR_REVIEW = 60;
// Сколько недавних итераций смотрит сверка документации: дальше прошлая сверка точно есть или неважна
const DOCS_WINDOW = 200;

export interface IterationRunnerDeps {
  iterations: IterationRepositoryPort;
  files: LoopFilesPort;
  git: GitClient;
  sessions: AgentSessionService;
  verification: VerificationService;
  rollback: RollbackService;
  prompts: PromptRenderer;
  profiles: AgentProfilePolicy;
  outcomes: IterationOutcomePolicy;
  backlog: BacklogService;
  taskView: AgentTaskViewPolicy;
  taskBlock: TaskBlockPolicy;
  costs: CostAnomalyPolicy;
  durations: DurationAnomalyPolicy;
  backlogReview: BacklogReviewPolicy;
  completions: AgentCompletionService;
  docs: DocsUpkeepPolicy;
  settings: SettingsRepository;
  notifier: Notifier;
  openProject: (projectId: string) => void;
}

// Итерация: задача из бэклога → сессия агента → проверка → короткие починки → коммит остаётся или откат.
// Возвращает решение об итоге: движку нужны счёт неудач и пауза
export class IterationRunner {
  public constructor(private readonly deps: IterationRunnerDeps) {}

  // Пора ли сверить документацию с кодом: набралось N задач с коммитами после прошлой сверки
  public async docsDue(project: Project): Promise<boolean> {
    const every = project.config.docs.everyIterations;
    if (every === 0) return false;
    const recent = await this.deps.iterations.list(project.id, DOCS_WINDOW, null);
    return this.deps.docs.isDue(recent, every);
  }

  // work — подзадача, над которой идёт итерация; null — планирование (работы нет или его попросил человек) или
  // сверка документации (requested docs)
  public async run(
    context: RunContext,
    requested: SessionMode,
    work: CurrentWork | null,
  ): Promise<{ decision: OutcomeDecision | null; costUsd: number }> {
    const project = context.project;
    const number = await context.nextIterationNumber();
    const heads = await this.captureHeads(project);
    const task = requested === 'task' ? this.sessionTask(work) : null;
    const profile = this.deps.profiles.select(project.config, task, requested);
    const subtask = profile.mode === 'task' && work?.subtask ? work.subtask : null;
    const docs = profile.mode === 'docs';
    // Размеры файлов памяти цикла на старте: отчёт за период найдёт, что агент дописал
    const [decisions, analysis] = await Promise.all(
      (['decisions', 'analysis'] as const).map(key => this.deps.files.length(project, key)),
    );
    const iteration = Iteration.start(
      {
        id: randomUUID(),
        projectId: project.id,
        number,
        kind: profile.mode === 'plan' ? 'plan' : docs ? 'docs' : 'task',
        task: profile.task,
        work:
          work && subtask
            ? await this.deps.backlog.iterationWork(work.item, subtask, project.slot)
            : null,
        model: profile.model,
        effort: profile.effort,
        branch: context.run.branch,
        startedAt: context.now(),
      },
      { decisions, analysis },
    );
    context.run.beginIteration(number, profile.task, iteration.snapshot().kind);
    context.beginIterationScope();
    await context.saveIteration(iteration);
    context.publishStatus();
    await context.log(
      'info',
      t(profile.chrome ? 'journal:runner.startBrowser' : 'journal:runner.start', {
        number,
        work:
          profile.mode === 'plan'
            ? t('journal:runner.planning')
            : docs
              ? t('journal:runner.docs', { files: project.config.docs.files.join(', ') })
              : (profile.task ?? ''),
        model: profile.model,
        effort: profile.effort,
      }),
    );

    const stopWatchingDuration = await this.watchDuration(context, number);
    // Разовые указания расходуются этой итерацией; если человек её прервёт, они вернутся в очередь
    let consumed: AgentNote[] = [];
    try {
      let prompt: string;
      if (docs) {
        prompt = await this.docsPrompt(context, number);
      } else {
        const template = (await this.deps.files.read(project, 'prompt')).content;
        const notes = await this.takeNotes(context, profile.mode === 'plan');
        consumed = notes.consumed;
        prompt =
          this.deps.prompts.render(template, project) +
          (requested === 'plan' ? planOnlyAddendum() : '') +
          focusAddendum(project.config.focus) +
          taskSizingAddendum(project.config.tagRules) +
          workflowAddendum(project.config.workflow, profile.mode === 'plan') +
          (work && subtask
            ? t('prompts:taskHeading', {
                task: this.deps.taskView.work(
                  work.item,
                  subtask,
                  false,
                  await this.deps.backlog.predecessors(work.item),
                ),
              })
            : '') +
          `\n\n${this.deps.taskView.commands(subtask ? 'work' : 'plan', taskAuthor(project.config.workflow), project.config.workflow.planEdits)}` +
          protectedPathsAddendum(project.config.protectedPaths) +
          gitRulesAddendum(project, context.run.branch) +
          memoryArchiveAddendum(join(project.loopDir, ARCHIVE_DIR)) +
          notesAddendum(notes.texts) +
          (work && subtask && `${work.item.body}\n${subtask.body}`.includes(`${ATTACHMENTS_DIR}/`)
            ? attachmentsAddendum(project.rootDir)
            : '');
      }
      const logPath = this.deps.files.iterationLogPath(project, number, '');
      if (
        (await this.deps.sessions.run(context, {
          iteration,
          profile,
          prompt,
          logPath,
          heads,
          tasks: docs
            ? { kind: 'read' }
            : work && subtask
              ? { kind: 'work', itemId: work.item.id, subtaskId: subtask.id }
              : { kind: 'plan', origin: 'agent' },
        })) === 'stopped'
      ) {
        return this.interruptWhileWaiting(context, iteration);
      }

      let result = await this.verify(context, heads);
      for (
        let attempt = 1;
        result.reason && attempt <= project.config.loop.fixAttempts;
        attempt += 1
      ) {
        // Красная проверка сначала чинится короткой сессией по тексту ошибки: это дешевле, чем делать задачу заново
        iteration.recordFixAttempt();
        await context.saveIteration(iteration);
        context.run.enter('fixing');
        context.publishStatus();
        await context.log(
          'warn',
          t('journal:runner.fixAttempt', { attempt, reason: firstLine(result.reason) }),
        );
        const fixTemplate = (await this.deps.files.read(project, 'fixPrompt')).content;
        const fixPrompt = `${this.deps.prompts.render(fixTemplate, project)}\n\`\`\`\n${result.reason}\n\`\`\`\n${protectedPathsAddendum(project.config.protectedPaths)}${gitRulesAddendum(project, context.run.branch)}`;
        const fixProfile = this.deps.profiles.select(project.config, task, 'fix');
        const fixLog = this.deps.files.iterationLogPath(project, number, `-fix${attempt}`);
        if (
          (await this.deps.sessions.run(context, {
            iteration,
            profile: fixProfile,
            prompt: fixPrompt,
            logPath: fixLog,
            heads,
          })) === 'stopped'
        ) {
          return this.interruptWhileWaiting(context, iteration);
        }
        result = await this.verify(context, heads);
      }

      const changes = await this.deps.backlog.changesBy(iteration.id);
      const decision = this.deps.outcomes.decide(
        {
          failureReason: result.reason,
          committedRepos: result.committedRepos.length,
          backlogChanged: changes.count > 0,
          upkeep: docs,
        },
        project.config.loop,
      );
      await this.settle(context, iteration, decision, result, heads, {
        task: docs ? t('journal:runner.docsTask') : profile.task,
        work: work && subtask ? { item: work.item, subtask } : null,
      });
      await this.watchCost(context, iteration);
      return { decision, costUsd: iteration.costUsd };
    } catch (error) {
      if (error instanceof IterationAborted && iteration.isRunning) {
        await this.rollbackAborted(context, iteration, heads);
        await this.returnNotes(context, consumed);
        return { decision: null, costUsd: iteration.costUsd };
      }
      if (iteration.isRunning) {
        const reason =
          error instanceof RunAborted
            ? t('journal:runner.abortedNow')
            : error instanceof Error
              ? error.message
              : String(error);
        iteration.finish('interrupted', context.now(), { reason });
        await context.saveIteration(iteration);
      }
      throw error;
    } finally {
      stopWatchingDuration();
      context.endIterationScope();
    }
  }

  // Прерванная человеком итерация ничего не теряет: коммиты в ветке -failed-N, правки в stash, бэклог как до неё.
  // Неудачей не считается и паузы после себя не ставит
  private async rollbackAborted(
    context: RunContext,
    iteration: Iteration,
    heads: RepoHead[],
  ): Promise<void> {
    context.run.enter('rolling-back');
    context.publishStatus();
    const report = await this.deps.rollback.rollback(heads, context.run.branch, iteration.number);
    for (const note of report.notes) await context.log('warn', note);
    await this.deps.backlog.revert(context.project.id, iteration.id);
    iteration.finish('interrupted', context.now(), {
      reason: t('journal:runner.interruptedReverted'),
      ...(report.failedBranch ? { failedBranch: report.failedBranch } : {}),
    });
    await context.saveIteration(iteration);
    await context.log(
      'warn',
      t(
        context.run.stopRequested
          ? 'journal:runner.interruptedStopping'
          : 'journal:runner.interruptedContinuing',
        { number: iteration.number },
      ),
    );
  }

  // Указания для этой итерации: постоянные — всегда, для планирования — в сессии планирования, разовые — один раз.
  // Израсходованные (разовые и сработавшие для планирования) убираются из очереди
  private async takeNotes(
    context: RunContext,
    planning: boolean,
  ): Promise<{ texts: string[]; consumed: AgentNote[] }> {
    const all = await this.deps.files.readNotes(context.project);
    const applies = (note: AgentNote): boolean =>
      note.scope === 'always' || note.scope === 'next' || (note.scope === 'plan' && planning);
    const used = all.filter(applies);
    if (used.length === 0) return { texts: [], consumed: [] };
    const consumed = used.filter(note => note.scope !== 'always');
    if (consumed.length > 0) {
      await this.deps.files.writeNotes(
        context.project,
        all.filter(note => !consumed.includes(note)),
      );
      context.publishNotes();
    }
    await context.log('info', t('journal:runner.notesPassed', { count: used.length }));
    const texts = used.map(
      note =>
        note.text +
        attachmentsText(
          note.attachments.map(file => this.deps.files.attachmentPath(context.project, file)),
        ),
    );
    return { texts, consumed };
  }

  // Прерванная человеком итерация не успела выполнить разовые указания: они возвращаются в очередь
  private async returnNotes(context: RunContext, consumed: AgentNote[]): Promise<void> {
    if (consumed.length === 0) return;
    const current = await this.deps.files.readNotes(context.project);
    const missing = consumed.filter(note => !current.some(entry => entry.id === note.id));
    if (missing.length === 0) return;
    await this.deps.files.writeNotes(context.project, [...missing, ...current]);
    context.publishNotes();
  }

  private async settle(
    context: RunContext,
    iteration: Iteration,
    decision: OutcomeDecision,
    result: VerificationResult,
    heads: RepoHead[],
    {
      task,
      work,
    }: { task: string | null; work: { item: { id: string }; subtask: { id: string } } | null },
  ): Promise<void> {
    const project = context.project;
    switch (decision.outcome) {
      case 'rolled-back': {
        const reason = result.reason ?? t('journal:runner.checkFailed');
        context.run.enter('rolling-back');
        context.publishStatus();
        const report = await this.deps.rollback.rollback(
          heads,
          context.run.branch,
          iteration.number,
        );
        for (const note of report.notes) await context.log('warn', note);
        await this.deps.backlog.revert(project.id, iteration.id);
        await this.deps.files.append(
          project,
          'failures',
          t('journal:runner.failureEntry', {
            stamp: localStamp(new Date()),
            number: iteration.number,
            task: task ?? t('journal:runner.planning'),
            reason,
          }),
        );
        context.publishFiles(['failures']);
        iteration.finish('rolled-back', context.now(), {
          reason,
          ...(report.failedBranch ? { failedBranch: report.failedBranch } : {}),
        });
        await context.saveIteration(iteration);
        await context.log('error', t('journal:runner.rolledBack', { reason: firstLine(reason) }));
        if (work) await this.blockIfStuck(context, task, work.item.id);
        if (this.deps.settings.get().notifyOnFailure) {
          this.deps.notifier.notify(
            t('journal:runner.rolledBackTitle', {
              project: project.name,
              number: iteration.number,
            }),
            firstLine(reason),
            () => this.deps.openProject(project.id),
          );
        }
        return;
      }
      case 'committed': {
        if (project.config.loop.trailer) await this.markCommits(context, result.committedRepos);
        const commits = await this.collectCommits(result.committedRepos);
        // Планка храповиков опускается до нового уровня в репозиториях с коммитами
        const repos = result.committedRepos.map(entry => entry.repo);
        await this.deps.verification.measureBaselines(
          project,
          repos,
          context.baselines,
          context.signal,
        );
        if (work) await this.closeUnmarked(context, iteration, work.subtask.id);
        await this.reviewBacklog(context, iteration);
        await this.archiveFinished(context);
        iteration.finish('committed', context.now(), { commits });
        await context.saveIteration(iteration);
        await context.log(
          'info',
          t('journal:runner.committed', { repos: repos.map(repo => repo.name).join(', ') }),
        );
        return;
      }
      case 'backlog-updated':
        await this.reviewBacklog(context, iteration);
        await this.archiveFinished(context);
        iteration.finish('backlog-updated', context.now());
        await context.saveIteration(iteration);
        await context.log('info', t('journal:runner.backlogUpdated'));
        return;
      case 'empty':
        if (iteration.snapshot().kind === 'docs') {
          iteration.finish('empty', context.now(), {
            reason: t('journal:runner.docsUpToDateReason'),
          });
          await context.saveIteration(iteration);
          await context.log('info', t('journal:runner.docsUpToDate'));
          return;
        }
        iteration.finish('empty', context.now(), {
          reason: t('journal:runner.emptyReason'),
        });
        await context.saveIteration(iteration);
        await context.log('warn', t('journal:runner.empty'));
        return;
    }
  }

  // Долгая итерация: одно предупреждение, когда она переваливает за порог от медианы недавних. Сессию не рвёт
  private async watchDuration(context: RunContext, number: number): Promise<() => void> {
    const project = context.project;
    const recent = await this.deps.iterations.list(project.id, 31, number);
    const durations = recent.flatMap(record =>
      record.finishedAt && record.outcome !== 'interrupted'
        ? [new Date(record.finishedAt).getTime() - new Date(record.startedAt).getTime()]
        : [],
    );
    const threshold = this.deps.durations.thresholdMs(
      durations,
      project.config.loop.durationAlertFactor,
    );
    if (threshold === null) return () => undefined;
    const timer = setTimeout(() => {
      const text = t('journal:runner.longIteration', {
        number,
        minutes: Math.round(threshold / 60_000),
      });
      void context.log('warn', text);
      this.deps.notifier.notify(
        t('journal:runner.longIterationTitle', { project: project.name }),
        text,
        () => this.deps.openProject(project.id),
      );
    }, threshold);
    return () => clearTimeout(timer);
  }

  // Новые задачи итерации сверяются дешёвой моделью с фокусом, blocked.md и правилами человека.
  // Сбой проверки задачи не трогает: цикл не должен терять работу агента из-за проверяющего
  private async reviewBacklog(context: RunContext, iteration: Iteration): Promise<void> {
    const project = context.project;
    const settings = project.config.loop.backlogReview;
    if (!settings.enabled) return;
    const tasks = (await this.deps.backlog.changesBy(iteration.id)).createdItems;
    if (tasks.length === 0) return;
    const blocked = settings.checkBlocked
      ? this.deps.backlogReview.blockedText(
          (await this.deps.backlog.finished(project.id, 'blocked', BLOCKED_FOR_REVIEW, 0)).items,
        )
      : '';
    const focus = {
      allowed: project.config.focus.map(kind => focusPrompt(kind)),
      banned: TASK_FOCUS_KINDS.filter(kind => !project.config.focus.includes(kind)).map(kind =>
        focusPrompt(kind),
      ),
    };
    if (!this.deps.backlogReview.hasRules(settings, focus.banned.length > 0, blocked)) return;
    const answer = await this.deps.completions
      .complete(project.config, 'summary', {
        prompt: this.deps.backlogReview.prompt(tasks, settings, focus, blocked),
        cwd: project.rootDir,
      })
      .catch((error: unknown) => {
        void context.log(
          'warn',
          t('journal:runner.backlogReviewFailed', {
            error: error instanceof Error ? error.message : String(error),
          }),
        );
        return null;
      });
    if (!answer) return;
    iteration.addUsage(answer.costUsd, null);
    await context.saveIteration(iteration);
    const rejected = this.deps.backlogReview.parse(answer.text, tasks);
    if (rejected === null) {
      await context.log('warn', t('journal:runner.backlogReviewUnreadable'));
      return;
    }
    if (rejected.length === 0) {
      await context.log('info', t('journal:runner.backlogReviewAccepted', { count: tasks.length }));
      return;
    }
    for (const verdict of rejected)
      await context.log(
        'warn',
        t('journal:runner.backlogReviewRejected', {
          title: verdict.task.title,
          reason: verdict.reason,
        }),
      );
    if (settings.action === 'block')
      for (const verdict of rejected)
        await this.deps.backlog.finish(
          verdict.task.id,
          'blocked',
          t('journal:runner.backlogReviewBlockReason', { reason: verdict.reason }),
          iteration.id,
          context.now(),
        );
    this.deps.notifier.notify(
      t('journal:runner.backlogReviewTitle', { project: project.name }),
      t(
        settings.action === 'block'
          ? 'journal:runner.backlogReviewBlocked'
          : 'journal:runner.backlogReviewKept',
        { count: rejected.length },
      ),
      () => this.deps.openProject(project.id),
    );
  }

  // Подозрительно дорогая итерация: запись в журнал и уведомление, цикл не останавливается
  private async watchCost(context: RunContext, iteration: Iteration): Promise<void> {
    const project = context.project;
    const recent = await this.deps.iterations.list(project.id, 31, iteration.number);
    const costs = recent.map(record => record.costUsd ?? 0);
    if (!this.deps.costs.isExpensive(iteration.costUsd, costs, project.config.loop.costAlertFactor))
      return;
    const text = t('journal:runner.costlyIteration', {
      number: iteration.number,
      cost: iteration.costUsd.toFixed(2),
    });
    await context.log('warn', text);
    this.deps.notifier.notify(
      t('journal:runner.costlyIterationTitle', { project: project.name }),
      text,
      () => this.deps.openProject(project.id),
    );
  }

  // Подзадача, откатившаяся несколько раз подряд, блокирует свою задачу: следующая итерация возьмёт другую
  private async blockIfStuck(
    context: RunContext,
    task: string | null,
    itemId: string,
  ): Promise<void> {
    const project = context.project;
    const limit = project.config.loop.maxTaskRollbacks;
    if (!task || limit <= 0) return;
    const recent = await this.deps.iterations.list(project.id, limit, null);
    if (!this.deps.taskBlock.shouldBlock(task, recent, limit)) return;
    await this.deps.backlog.finish(
      itemId,
      'blocked',
      t('journal:runner.stuckReason', { count: limit }),
      null,
      context.now(),
    );
    await context.log('warn', t('journal:runner.stuck', { count: limit, task }));
  }

  // Агент закоммитил, но не отметил подзадачу: она закрывается, иначе следующая итерация делала бы её заново.
  // Недоделанное поймает приёмка задачи
  private async closeUnmarked(
    context: RunContext,
    iteration: Iteration,
    subtaskId: string,
  ): Promise<void> {
    const subtask = await this.deps.backlog.subtask(subtaskId);
    if (!subtask || subtask.status !== 'open') return;
    await this.deps.backlog.setSubtaskStatus(
      subtaskId,
      'done',
      t('journal:runner.unmarkedReason'),
      iteration.id,
      context.now(),
    );
    await context.log('warn', t('journal:runner.unmarked', { title: subtask.title }));
  }

  // Причины откатов прошлых задач уходят в архив логов: агент читает только свежие
  public async archiveFinished(context: RunContext): Promise<void> {
    await this.deps.files.archiveFailures(context.project);
    context.publishFiles(['failures']);
  }

  private async verify(context: RunContext, heads: RepoHead[]): Promise<VerificationResult> {
    context.run.enter('verifying');
    context.publishStatus();
    const result = await this.deps.verification.verify(
      context.project,
      heads,
      context.baselines,
      context.signal,
    );
    // Оборванная проверка красная не из-за кода: итог решает стоп, а не причина из проверки
    context.throwIfAborted();
    return result;
  }

  private async interruptWhileWaiting(
    context: RunContext,
    iteration: Iteration,
  ): Promise<{ decision: null; costUsd: number }> {
    const cause = context.run.stopReason ?? t('journal:runner.limitStopped');
    iteration.finish('interrupted', context.now(), {
      reason: t('journal:runner.limitInterrupted', { cause }),
    });
    await context.saveIteration(iteration);
    return { decision: null, costUsd: iteration.costUsd };
  }

  // Промпт сверки документации: что изменилось после прошлой сверки и какие файлы скрыты .gitignore
  private async docsPrompt(context: RunContext, number: number): Promise<string> {
    const project = context.project;
    const recent = await this.deps.iterations.list(project.id, DOCS_WINDOW, number);
    return (
      docsUpkeepPrompt({
        projectName: project.name,
        docs: project.config.docs,
        repos: project.config.repos
          .map(repo => `- ${repo.name}: ${relative(project.workDir, project.repoDir(repo)) || '.'}`)
          .join('\n'),
        changes: this.deps.docs.changes(recent),
        localFiles: await this.ignoredDocs(project),
      }) +
      protectedPathsAddendum(project.config.protectedPaths) +
      gitRulesAddendum(project, context.run.branch)
    );
  }

  // Файлы документации, скрытые .gitignore, по репозиториям; шаблоны с * проверить нельзя, они пропускаются
  private async ignoredDocs(project: Project): Promise<{ repo: string; file: string }[]> {
    const pairs = project.config.repos.flatMap(repo =>
      project.config.docs.files.filter(file => !file.includes('*')).map(file => ({ repo, file })),
    );
    const checked = await Promise.all(
      pairs.map(async ({ repo, file }) =>
        (await this.deps.git.isIgnored(project.repoDir(repo), file))
          ? [{ repo: repo.name, file }]
          : [],
      ),
    );
    return checked.flat();
  }

  // Название итерации и метки для выбора модели: задача и подзадача вместе
  private sessionTask(work: CurrentWork | null): SessionTask | null {
    if (!work?.subtask) return null;
    const { item, subtask } = work;
    return {
      title: subtask.title === item.title ? item.title : `${item.title} › ${subtask.title}`,
      tags: [...new Set([...item.tags, ...subtask.tags])],
    };
  }

  private async captureHeads(project: Project): Promise<RepoHead[]> {
    return Promise.all(
      project.config.repos.map(async repo => {
        const dir = project.repoDir(repo);
        return { repo, dir, head: await this.deps.git.head(dir) };
      }),
    );
  }

  // Отметка Autopilot в принятых коммитах до того, как итерация их запомнит: sha после неё новые. Сбой не мешает
  // принятию: коммиты остаются без отметки, причина — в журнале
  private async markCommits(context: RunContext, repos: RepoHead[]): Promise<void> {
    for (const entry of repos) {
      const marked = await this.deps.git.addTrailer(entry.dir, entry.head, AUTOPILOT_TRAILER);
      if (!marked)
        await context.log('warn', t('journal:runner.trailerFailed', { repo: entry.repo.name }));
    }
  }

  private async collectCommits(repos: RepoHead[]): Promise<IterationCommit[]> {
    const lists = await Promise.all(
      repos.map(async entry =>
        (await this.deps.git.commitsSince(entry.dir, entry.head)).map(commit => ({
          ...commit,
          repo: entry.repo.name,
        })),
      ),
    );
    return lists.flat();
  }
}

// Время для файлов, которые читает человек: местное, как в журнале старого цикла
function localStamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}
