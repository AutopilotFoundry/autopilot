import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { FinishedOutcome, IterationKind } from '@shared/loop';
import {
  acceptanceActive,
  reviewerQueue,
  techReviewModels,
  techReviewSettings,
} from '@shared/project-config';
import type { AgentSetup, ModelProfiles, ProjectConfig } from '@shared/project-config';
import { NO_BROWSER_TAG } from '@shared/tasks';
import type { BacklogItemRecord } from '@shared/tasks';

import type { Notifier } from '../../../platform/desktop/desktop';
import type { GitClient } from '../../../platform/git/git.client';
import { t } from '../../../shared/i18n';
import type { BacklogService } from '../../backlog';
import { Iteration } from '../../iteration';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project } from '../../project';
import type { AcceptancePolicy, GateStep, RepoDigest } from '../domain/polices/acceptance.policy';
import type { AgentProfile, AgentProfilePolicy } from '../domain/polices/agent-profile.policy';
import type { AgentTaskViewPolicy } from '../domain/polices/agent-task-view.policy';
import type { BranchPolicy } from '../domain/polices/branch.policy';
import type { CodeReviewPolicy, ReviewFinding } from '../domain/polices/code-review.policy';
import type { HumanCheckPolicy } from '../domain/polices/human-check.policy';

import type { AgentSessionService } from './agent-session.service';
import type { TaskAccess } from './agent-task.gateway';
import type { CodeReviewService } from './code-review.service';
import { focusAddendum, refillAddendum, taskSizingAddendum } from './prompt-renderer';
import { IterationAborted } from './run-context';
import type { RunContext } from './run-context';
import type { RepoHead } from './verification.service';

// Сколько следующих задач бэклога продакт-менеджер видит рядом со своей: чтобы не втянуть их в неё
const NEXT_ITEMS = 10;
// Сколько задач продакт-менеджер заводит за одно планирование
const PLAN_TASKS = 5;
// Сколько задач без браузера он заводит за дозаправку свободного слота
const REFILL_TASKS = 2;

export interface AcceptanceDeps {
  iterations: IterationRepositoryPort;
  files: LoopFilesPort;
  backlog: BacklogService;
  sessions: AgentSessionService;
  review: CodeReviewService;
  reviewers: CodeReviewPolicy;
  policy: AcceptancePolicy;
  branches: BranchPolicy;
  taskView: AgentTaskViewPolicy;
  git: GitClient;
  checks: HumanCheckPolicy;
  profiles: AgentProfilePolicy;
  notifier: Notifier;
  openProject: (projectId: string) => void;
}

// Итог итерации приёмки
interface Settled {
  outcome: FinishedOutcome;
  reason: string;
}

// Решение круга: появляется, только если сессия дошла до ответа (или явно не дала его)
interface Decision {
  step: GateStep | null;
  unresolved: ReviewFinding[];
}

// Приёмка задачи бэклога в режиме complete. До работы продакт-менеджер пишет требования и делит задачу на подзадачи,
// сверяя её с целью проекта. Когда все подзадачи закрыты, техревьюер смотрит только её коммиты и, пока находит
// важное, возвращает подзадачами, не тратя сессию продакт-менеджера. Затем продакт-менеджер решает по требованиям.
// У техревью и продакт-менеджера свои лимиты возвратов; исчерпан — задача уходит человеку (blocked).
// Проверяющие код не меняют — тронутое откатывается; неудачей цикла приёмка не считается
export class AcceptanceService {
  public constructor(private readonly deps: AcceptanceDeps) {}

  public needsSpec(project: Project, item: BacklogItemRecord): boolean {
    return (
      acceptanceActive(project.config.workflow) &&
      this.deps.policy.needsSpec(item, project.config.workflow.acceptance)
    );
  }

  // Принимается ли задача, у которой закрыты все подзадачи; иначе она просто сделана
  public gates(project: Project, item: BacklogItemRecord): boolean {
    return acceptanceActive(project.config.workflow) && this.deps.policy.accepts(item);
  }

  // Откуда считать код задачи: коммиты на старте первой подзадачи, если продакт-менеджер не записал их раньше
  public async markStart(context: RunContext, item: BacklogItemRecord): Promise<void> {
    if (!this.gates(context.project, item) || Object.keys(item.bases).length > 0) return;
    const heads = await this.deps.review.captureHeads(context.project);
    await this.deps.backlog.update(item.id, {
      bases: Object.fromEntries(heads.map(entry => [entry.repo.name, entry.head])),
    });
  }

  // Требования к задаче до работы. Без разборчивого ответа задача идёт без требований: следующая итерация не платит
  // за ту же попытку снова. decided false — сессия оборвалась до ответа, цикл считает это неудачей
  public async spec(
    context: RunContext,
    item: BacklogItemRecord,
  ): Promise<{ costUsd: number; decided: boolean }> {
    const project = context.project;
    const next = (await this.deps.backlog.open(project.id))
      .filter(entry => entry.id !== item.id)
      .slice(0, NEXT_ITEMS)
      .map(entry => entry.title);
    const heads = await this.deps.review.captureHeads(project);
    const result = await this.pmSession(context, {
      kind: 'spec',
      title: t('journal:acceptance.specTitle', { title: item.title }),
      item,
      browser: false,
      prompt: specPath =>
        this.deps.policy.specPrompt({ ...this.brief(project), item, nextItems: next, specPath }),
      settle: async text => {
        const spec = text === null ? null : this.deps.policy.spec(text);
        if (spec === null) {
          await this.deps.backlog.update(item.id, { specced: true });
          await context.log('warn', t('journal:acceptance.specUnreadable', { title: item.title }));
          return { outcome: 'empty', reason: t('journal:acceptance.specUnreadableReason') };
        }
        if (spec.decision === 'reject') {
          await this.deps.backlog.finish(
            item.id,
            'blocked',
            t('journal:acceptance.rejectedNote', { reason: spec.reason }),
            null,
            context.now(),
          );
          await context.log(
            'warn',
            t('journal:acceptance.rejected', { title: item.title, reason: spec.reason }),
          );
          return {
            outcome: 'backlog-updated',
            reason: t('journal:acceptance.rejectedReason', { reason: spec.reason }),
          };
        }
        const requirements = this.deps.policy.requirements(spec);
        await this.deps.backlog.update(item.id, {
          specced: true,
          goal: spec.goal,
          requirements,
          outOfScope: spec.outOfScope,
          // Ветку задачи называет продакт-менеджер, пока её не создали
          ...(this.deps.branches.usesTaskBranches(project.config) &&
          item.branch === null &&
          spec.slug
            ? {
                branch: await this.freeBranch(
                  project,
                  this.deps.branches.taskBranch(project.config.loop.git.taskBranchPattern, item, {
                    kind: spec.kind,
                    slug: spec.slug,
                  }),
                ),
              }
            : {}),
          bases: Object.fromEntries(heads.map(entry => [entry.repo.name, entry.head])),
        });
        await this.deps.backlog.addSubtasks(
          item.id,
          spec.subtasks.map(gap => this.deps.policy.subtask(gap, 'spec')),
          null,
          'pm',
          null,
          context.now(),
        );
        await context.log(
          'info',
          spec.subtasks.length > 0
            ? t('journal:acceptance.specDoneSubtasks', {
                title: item.title,
                count: requirements.length,
                subtasks: spec.subtasks.length,
              })
            : t('journal:acceptance.specDone', { title: item.title, count: requirements.length }),
        );
        return {
          outcome: 'committed',
          reason: t('journal:acceptance.specReason', {
            count: requirements.length,
            goal: spec.goal,
          }),
        };
      },
    });
    return { costUsd: result.costUsd, decided: result.settled || context.run.stopRequested };
  }

  // Планирование, когда задачи ставит продакт-менеджер: на пустом бэклоге или по кнопке человека. created — сколько
  // задач он завёл; 0 цикл считает пустым проходом.
  // refill — дозаправка свободного слота, пока готовые задачи ждут браузер: не больше двух задач, все без браузера
  // (метку ставит цикл, а не только просьба в промпте), в стороне от задач busy
  public async plan(
    context: RunContext,
    refill: { busy: string[] } | null = null,
  ): Promise<{ costUsd: number; created: number }> {
    const project = context.project;
    let created = 0;
    const result = await this.pmSession(context, {
      kind: 'plan',
      title: t(refill ? 'journal:acceptance.refillTitle' : 'journal:acceptance.planTitle'),
      item: null,
      browser: false,
      tasks: { kind: 'plan', origin: 'pm' },
      prompt: () =>
        this.deps.policy.planPrompt({
          ...this.brief(project),
          analysisPath: join(project.loopDir, 'analysis.md'),
          maxTasks: refill ? REFILL_TASKS : PLAN_TASKS,
          rules:
            (refill ? refillAddendum(refill.busy, REFILL_TASKS) : '') +
            focusAddendum(project.config.focus) +
            taskSizingAddendum(project.config.tagRules) +
            `\n\n${this.deps.taskView.commands('plan', 'pm', project.config.workflow.planEdits)}`,
        }),
      settle: async (_text, iterationId) => {
        const items = (await this.deps.backlog.changesBy(iterationId)).createdItems;
        created = items.length;
        if (refill)
          for (const item of items.filter(entry => !entry.tags.includes(NO_BROWSER_TAG)))
            await this.deps.backlog.update(item.id, { tags: [...item.tags, NO_BROWSER_TAG] });
        await context.log(
          created > 0 ? 'info' : 'warn',
          created > 0
            ? t('journal:acceptance.planCreated', { count: created })
            : t('journal:acceptance.planNone'),
        );
        return created > 0
          ? {
              outcome: 'backlog-updated',
              reason: t('journal:acceptance.planReason', { count: created }),
            }
          : { outcome: 'empty', reason: t('journal:acceptance.planNone') };
      },
    });
    return { costUsd: result.costUsd, created };
  }

  // Приёмка задачи, у которой закрыты все подзадачи. decided false — продакт-менеджер оборвался до решения при
  // идущем цикле: приёмка повторится, а цикл считает это неудачей, чтобы не крутиться бесконечно
  public async run(
    context: RunContext,
    item: BacklogItemRecord,
  ): Promise<{ costUsd: number; decided: boolean }> {
    const project = context.project;
    const acceptance = project.config.workflow.acceptance;
    let current = item;
    let costUsd = 0;
    // Замечания, которые техревью уже не может вернуть (круги исчерпаны): по ним решает продакт-менеджер
    let unresolved: ReviewFinding[] = [];
    if (acceptance.techReview.enabled) {
      const review = await this.techReview(context, current);
      costUsd += review.costUsd;
      if (review.item === null) return { costUsd, decided: true };
      current = review.item;
      if (review.step.kind !== 'pass' || !acceptance.pm.enabled) {
        await this.applyStep(context, current, review.step, 'review');
        return { costUsd, decided: true };
      }
      unresolved = review.unresolved;
    }
    if (context.run.stopRequested) return { costUsd, decided: true };
    // Браузер на приёмке — только у задачи, которой его дали метки при планировании (как и при работе над ней):
    // без такой метки живой проверки не требуют. code — по коду всегда; live — задачу с браузером без живой проверки
    // не принимают
    const check = acceptance.pm.check;
    const browser =
      check !== 'code' && this.deps.profiles.usesBrowser(project.config, current.tags);
    const live = { browser, required: browser && check === 'live' };
    const reviewed = current;
    const decision: Decision = { step: null, unresolved };
    const heads = await this.deps.review.captureHeads(project);
    const repeat = this.deps.policy.repeatRound(reviewed);
    const digest = await this.digest(reviewed, heads, repeat);
    const verdict = await this.pmSession(context, {
      kind: 'acceptance',
      title: t('journal:acceptance.verdictTitle', { title: reviewed.title }),
      item: reviewed,
      browser: live.browser,
      prompt: verdictPath =>
        this.deps.policy.verdictPrompt({
          ...this.brief(project),
          item: reviewed,
          findings: unresolved,
          live,
          verdictPath,
          digest,
          repeat,
        }),
      settle: text => {
        const parsed = text === null ? null : this.deps.policy.verdict(text);
        if (parsed === null) {
          decision.step = this.deps.policy.afterSilence(reviewed, acceptance);
          return { outcome: 'empty', reason: t('journal:acceptance.verdictSilent') };
        }
        decision.step = this.deps.policy.afterVerdict(parsed, reviewed, acceptance);
        return this.stepOutcome(decision.step, parsed.checked || reviewed.title);
      },
    });
    costUsd += verdict.costUsd;
    // Сессия оборвалась до решения: задача остаётся, приёмка повторится в следующем круге цикла. Решение запоминает,
    // до каких коммитов продакт-менеджер смотрел задачу: повторная сдача покажет ему только новые
    if (decision.step !== null) {
      const accepted = Object.fromEntries(heads.map(({ repo, head }) => [repo.name, head]));
      const marked = await this.deps.backlog.update(reviewed.id, { accepted });
      await this.applyStep(context, marked, decision.step, 'pm');
    }
    return { costUsd, decided: decision.step !== null || context.run.stopRequested };
  }

  // Сводка кода задачи для продакт-менеджера: коммиты и изменённые файлы по репозиториям. Он сверяет по ней, а не
  // исследует проект; в повторном круге — только коммиты после его прошлого решения
  private async digest(
    item: BacklogItemRecord,
    heads: RepoHead[],
    repeat: boolean,
  ): Promise<RepoDigest[]> {
    const digests = await Promise.all(
      heads.map(async ({ repo, dir, head }): Promise<RepoDigest | null> => {
        const from = (repeat ? item.accepted[repo.name] : undefined) ?? item.bases[repo.name];
        if (!from || from === head) return null;
        const [commits, files] = await Promise.all([
          this.deps.git.commitsSince(dir, from),
          this.deps.git.diffStats(dir, from),
        ]);
        return commits.length > 0 ? { repo: repo.name, from, commits, files } : null;
      }),
    );
    return digests.filter(digest => digest !== null);
  }

  // Круг техревью: только код задачи, в повторном круге — коммиты после прошлого. item null — круг не состоялся,
  // потому что цикл останавливается: приёмка повторится после запуска
  private async techReview(
    context: RunContext,
    item: BacklogItemRecord,
  ): Promise<{
    costUsd: number;
    item: BacklogItemRecord | null;
    step: GateStep;
    unresolved: ReviewFinding[];
  }> {
    const project = context.project;
    const acceptance = project.config.workflow.acceptance;
    const heads = await this.deps.review.captureHeads(project);
    // Охват task: каждый круг смотрит весь код задачи от её начала, а не только после прошлого круга
    const { ranges, advance } = await this.deps.review.featureRanges(
      project,
      heads,
      acceptance.techReview.scope === 'task' ? { bases: item.bases, reviewed: {} } : item,
    );
    const settings = techReviewSettings(project.config);
    if (this.deps.review.isEmpty(ranges)) {
      await context.log('info', t('journal:acceptance.techSkipped', { title: item.title }));
      return { costUsd: 0, item, step: { kind: 'pass' }, unresolved: [] };
    }
    const decision: Decision = { step: null, unresolved: [] };
    const result = await this.deps.review.session(
      context,
      {
        heads,
        ranges,
        title: t('journal:acceptance.techTitle', { title: item.title }),
        focus: this.deps.policy.reviewFocus(item),
        models: techReviewModels(project.config),
        settings,
        work: await this.deps.backlog.iterationWork(item, null, project.slot),
      },
      async findings => {
        await this.deps.review.advanceMarks(project, heads, advance);
        const relevant = this.deps.reviewers.relevant(findings, settings.minSeverity);
        const step = this.deps.policy.afterReview(relevant, item, acceptance);
        decision.step = step;
        if (step.kind !== 'pass') return this.stepOutcome(step, '');
        decision.unresolved = relevant;
        return {
          outcome: 'committed',
          reason:
            relevant.length > 0
              ? t('journal:acceptance.techExhausted', { count: relevant.length })
              : t('journal:acceptance.techClean'),
        };
      },
    );
    if (decision.step === null) {
      if (context.run.stopRequested)
        return { costUsd: result.costUsd, item: null, step: { kind: 'pass' }, unresolved: [] };
      // Ревьюер не ответил, но цикл идёт: решение остаётся за продакт-менеджером, без него — задача принята
      await context.log('warn', t('journal:acceptance.techNoReport', { title: item.title }));
      return { costUsd: result.costUsd, item, step: { kind: 'pass' }, unresolved: [] };
    }
    const reviewed = {
      ...item.reviewed,
      ...Object.fromEntries(heads.map(entry => [entry.repo.name, entry.head])),
    };
    await this.deps.backlog.update(item.id, { reviewed });
    return {
      costUsd: result.costUsd,
      item: { ...item, reviewed },
      step: decision.step,
      unresolved: decision.unresolved,
    };
  }

  // Итог круга: возврат подзадачами (растёт счётчик своего круга), передача человеку или принятие
  private async applyStep(
    context: RunContext,
    item: BacklogItemRecord,
    step: GateStep,
    from: 'review' | 'pm',
  ): Promise<void> {
    if (step.kind === 'return') {
      await this.deps.backlog.addSubtasks(
        item.id,
        step.gaps.map(gap => this.deps.policy.subtask(gap, from)),
        null,
        from === 'review' ? 'review' : 'acceptance',
        null,
        context.now(),
      );
      await this.deps.backlog.update(item.id, {
        reviewReturns: item.reviewReturns + (from === 'review' ? 1 : 0),
        pmReturns: item.pmReturns + (from === 'pm' ? 1 : 0),
        lastReturned: step.gaps.map(gap => gap.title),
      });
      const who =
        from === 'review' ? t('journal:acceptance.whoReview') : t('journal:acceptance.whoPm');
      await context.log(
        'warn',
        step.gaps.length > 0
          ? t('journal:acceptance.returned', { title: item.title, who, count: step.gaps.length })
          : t('journal:acceptance.silent', { title: item.title, who }),
      );
      return;
    }
    if (step.kind === 'block') {
      await this.deps.backlog.finish(item.id, 'blocked', step.reason, null, context.now());
      await context.log(
        'warn',
        t('journal:acceptance.blocked', { title: item.title, reason: step.reason }),
      );
      return;
    }
    await context.log('info', t('journal:acceptance.accepted', { title: item.title }));
    await this.complete(context, item, t('journal:acceptance.acceptedNote'));
  }

  // Задача сделана: принята приёмкой или закрыта без неё. С проверкой человеком она ждёт его решения
  public async complete(
    context: RunContext,
    item: BacklogItemRecord,
    note: string | null,
  ): Promise<void> {
    const settings = context.project.config.workflow.humanCheck;
    const check = this.deps.checks.required(settings, item.tags);
    await this.deps.backlog.complete(item.id, note, check, context.now());
    if (check)
      this.deps.notifier.notify(
        t('journal:check.notifyTitle', { project: context.project.name }),
        item.title,
        () => this.deps.openProject(context.project.id),
      );
    await context.log(
      'info',
      check
        ? t('journal:check.awaiting', { title: item.title })
        : t('journal:engine.taskDone', { title: item.title }),
    );
  }

  private stepOutcome(step: GateStep, accepted: string): Settled {
    if (step.kind === 'return')
      return {
        outcome: 'backlog-updated',
        reason: t('journal:acceptance.returnedReason', { count: step.gaps.length }),
      };
    if (step.kind === 'block')
      return {
        outcome: 'backlog-updated',
        reason: t('journal:acceptance.blockedReason', { reason: step.reason }),
      };
    return {
      outcome: 'committed',
      reason: t('journal:acceptance.acceptedReason', { title: accepted }),
    };
  }

  // Сессия продакт-менеджера: итерация своего вида, его очередь агентов, ответ JSON-файлом в logs. Код он не меняет:
  // тронутое откатывается. Бэклог он только читает, а при планировании заводит задачи (tasks); прерванная сессия
  // отменяет заведённое. settle получает текст ответа (null — файла нет) и id итерации и даёт итог; не вызывается,
  // если сессия оборвалась
  private async pmSession(
    context: RunContext,
    request: {
      kind: Extract<IterationKind, 'spec' | 'acceptance' | 'plan'>;
      title: string;
      // Задача, над которой работает продакт-менеджер; у планирования её нет
      item: BacklogItemRecord | null;
      browser: boolean;
      tasks?: TaskAccess;
      prompt: (answerPath: string) => string;
      settle: (text: string | null, iterationId: string) => Settled | Promise<Settled>;
    },
  ): Promise<{ costUsd: number; settled: boolean }> {
    const project = context.project;
    const heads = await this.deps.review.captureHeads(project);
    const number = await context.nextIterationNumber();
    const chain = this.pmChain(project.config);
    const pm = chain[0];
    if (!pm) throw new Error(t('journal:acceptance.noPm'));
    const { model, effort } = pm.models.plan;
    const [decisions, analysis] = await Promise.all(
      (['decisions', 'analysis'] as const).map(key => this.deps.files.length(project, key)),
    );
    const iteration = Iteration.start(
      {
        id: randomUUID(),
        projectId: project.id,
        number,
        kind: request.kind,
        task: request.title,
        work: request.item
          ? await this.deps.backlog.iterationWork(request.item, null, project.slot)
          : null,
        model,
        effort,
        branch: context.run.branch,
        startedAt: context.now(),
      },
      { decisions, analysis },
    );
    context.run.beginIteration(number, request.title, request.kind);
    context.beginIterationScope();
    await context.saveIteration(iteration);
    context.publishStatus();
    await context.log(
      'info',
      t(request.browser ? 'journal:acceptance.startBrowser' : 'journal:acceptance.start', {
        number,
        title: request.title,
        provider: pm.provider,
        model,
        effort,
      }),
    );
    const answerPath = join(
      project.logsDir,
      `${request.kind}-${String(number).padStart(3, '0')}.json`,
    );
    await rm(answerPath, { force: true });
    const profile: AgentProfile = {
      mode: 'review',
      profile: 'plan',
      model,
      effort,
      chrome: request.browser,
      tagModels: [],
      task: null,
      tags: [],
    };
    try {
      const outcome = await this.deps.sessions.run(context, {
        iteration,
        profile,
        prompt: request.prompt(answerPath),
        logPath: this.deps.files.iterationLogPath(project, number, ''),
        heads,
        chain,
        tasks: request.tasks ?? { kind: 'read' },
      });
      if (outcome === 'stopped') {
        iteration.finish('interrupted', context.now(), {
          reason: t('journal:acceptance.limitStopped'),
        });
        await context.saveIteration(iteration);
        return { costUsd: iteration.costUsd, settled: false };
      }
      await this.deps.review.undoReviewerEdits(context, heads, number);
      // Решение человека вместо ответа продакт-менеджера идёт тем же путём, что его вердикт
      const verdict = context.takeVerdict();
      if (verdict)
        await context.log(
          'info',
          t(verdict.pass ? 'journal:check.humanPassed' : 'journal:check.humanReturned', {
            title: request.title,
          }),
        );
      const text = verdict
        ? this.deps.policy.humanVerdict(verdict)
        : await readFile(answerPath, 'utf8').catch(() => null);
      const settled = await request.settle(text, iteration.id);
      iteration.finish(settled.outcome, context.now(), { reason: settled.reason });
      await context.saveIteration(iteration);
      return { costUsd: iteration.costUsd, settled: true };
    } catch (error) {
      if (iteration.isRunning) {
        if (error instanceof IterationAborted) {
          await this.deps.review.undoReviewerEdits(context, heads, number);
          await this.deps.backlog.revert(project.id, iteration.id);
        }
        iteration.finish('interrupted', context.now(), {
          reason: error instanceof Error ? error.message : String(error),
        });
        await context.saveIteration(iteration);
      }
      if (error instanceof IterationAborted) return { costUsd: iteration.costUsd, settled: false };
      throw error;
    } finally {
      context.endIterationScope();
    }
  }

  // Очередь продакт-менеджера: порядок как у ревьюеров (первым — агент другого провайдера), модели — свои
  private pmChain(config: ProjectConfig): AgentSetup[] {
    return reviewerQueue(config, config.workflow.acceptance.pm.models).map(
      ({ setup, model, effort }) => {
        const profile = { model, effort };
        const models: ModelProfiles = {
          task: profile,
          simple: profile,
          hard: profile,
          plan: profile,
          fix: profile,
          summary: profile,
        };
        return { ...setup, models };
      },
    );
  }

  private brief(project: Project): {
    projectName: string;
    idea: string;
    goals: string;
    workflow: ProjectConfig['workflow'];
    repos: string;
    taskBranches: boolean;
  } {
    return {
      projectName: project.name,
      idea: project.config.idea,
      goals: project.config.goals,
      workflow: project.config.workflow,
      repos: project.config.repos
        .map(repo => `- ${repo.name}: ${relative(project.workDir, project.repoDir(repo)) || '.'}`)
        .join('\n'),
      taskBranches: this.deps.branches.usesTaskBranches(project.config),
    };
  }

  // Имя, занятое веткой другой задачи хоть в одном репозитории, получает суффикс -2, -3…: задача не попадёт в чужую ветку
  private async freeBranch(project: Project, name: string): Promise<string> {
    const dirs = project.config.repos.map(repo => project.repoDir(repo));
    for (let attempt = 1; ; attempt += 1) {
      const branch = this.deps.branches.numbered(name, attempt);
      const taken = await Promise.all(dirs.map(dir => this.deps.git.branchExists(dir, branch)));
      if (!taken.includes(true)) return branch;
    }
  }
}
