import { randomUUID } from 'node:crypto';

import type { IterationCommit, MergeEntryView, MergeStep } from '@shared/loop';
import type { RepoConfig } from '@shared/project-config';
import type { BacklogItemRecord } from '@shared/tasks';

import type { Notifier } from '../../../../platform/desktop/desktop';
import type { GitClient } from '../../../../platform/git/git.client';
import type { EventBus } from '../../../../shared/event-bus';
import { t } from '../../../../shared/i18n';
import type { BacklogService } from '../../../backlog';
import { Iteration } from '../../../iteration';
import type { LoopFilesPort, Project, SlotProject } from '../../../project';
import type { AgentProfilePolicy } from '../../domain/polices/agent-profile.policy';
import type { AgentSessionService } from '../agent-session.service';
import { protectedPathsAddendum } from '../prompt-renderer';
import type { PromptRenderer } from '../prompt-renderer';
import type { RunContext } from '../run-context';
import type { RepoHead, VerificationService } from '../verification.service';

export interface MergeQueueDeps {
  git: GitClient;
  backlog: BacklogService;
  sessions: AgentSessionService;
  verification: VerificationService;
  profiles: AgentProfilePolicy;
  prompts: PromptRenderer;
  files: LoopFilesPort;
  bus: EventBus;
  notifier: Notifier;
  openProject: (projectId: string) => void;
}

// Репозиторий ветки в очереди: основная ветка на момент перебазирования и голова ветки после него
interface RepoMerge {
  repo: RepoConfig;
  // Папка проекта: здесь двигается основная ветка
  source: string;
  // Папка копии очереди: здесь ветка перебазируется и проверяется
  copy: string;
  target: string;
  head: string;
  commits: number;
}

// Ход ветки в очереди, пока идёт запуск: шаг, причина сбоя и проверенный результат. Сама очередь — задачи бэклога
// с состоянием слияния pending и failed: она переживает остановку цикла и падение приложения
interface Progress {
  step: MergeStep;
  reason: string | null;
  commits: number;
  // Проверенный результат: если основная ветка с тех пор не двинулась, повторная проверка не нужна
  verified: RepoMerge[] | null;
}

// Итог перемотки: слита, сбой или основная ветка двинулась и ветку надо перебазировать снова
type Attempt = 'merged' | 'failed' | 'retry';

// Очередь слияния параллельной работы: ветки сделанных задач по одной перебазируются на свежую основную ветку
// в своей копии, проверяются на результате (зелёные проверки до перебазирования ничего не гарантируют: две зелёные
// ветки вместе бывают красными) и перематывают основную ветку вперёд без коммитов слияния. Конфликт и красную
// проверку решает короткая сессия агента; не вышло — ветка остаётся как есть, задача ждёт решения человека.
// Основная ветка всех репозиториев двигается вместе: сбой перемотки одного возвращает уже перемотанные
export class MergeQueue {
  private readonly progress = new Map<string, Progress>();
  // Ручное слияние: какие ветки человек разрешил слить
  private readonly approved = new Set<string>();

  public constructor(private readonly deps: MergeQueueDeps) {}

  public approve(itemId: string): void {
    this.approved.add(itemId);
  }

  // Очередь для окна и Telegram: ход веток, если цикл идёт, иначе только состояние из бэклога
  public async views(project: Project, target: string | null): Promise<MergeEntryView[]> {
    const items = await this.deps.backlog.merging(project.id);
    return items.map(item => this.view(item, target));
  }

  // Следующая ветка, которую можно сливать: ждущие кнопки человека пропускаются, сбойные ждут его решения
  public async next(project: Project): Promise<BacklogItemRecord | null> {
    const items = await this.deps.backlog.merging(project.id);
    return (
      items.find(
        item =>
          item.merge === 'pending' &&
          (project.config.parallel.merge === 'auto' ||
            this.approved.has(item.id) ||
            this.progress.get(item.id)?.step !== 'awaiting'),
      ) ?? null
    );
  }

  // Есть ли ветки, которые слияние ещё возьмёт сам (без кнопки человека)
  public async hasWork(project: Project): Promise<boolean> {
    return (await this.next(project)) !== null;
  }

  // Одна ветка: перебазирование, проверки, ожидание человека или перемотка основной ветки. Возвращает репозитории,
  // чья основная ветка сдвинулась (пусто — сливать было нечего); null — ветка не слилась
  public async process(
    context: RunContext,
    lane: SlotProject,
    item: BacklogItemRecord,
    target: string,
    recordCost: (costUsd: number, failed: boolean) => void,
  ): Promise<RepoConfig[] | null> {
    const project = context.project;
    const branch = item.branch;
    if (!branch) {
      await this.fail(context, item, t('journal:merge.noBranch'));
      return null;
    }
    // Итерация заводится только если понадобился агент: чистое слияние без сессий не попадает в «Ход»
    const sessions: { iteration: Iteration | null } = { iteration: null };
    const session = async (): Promise<Iteration> => {
      sessions.iteration ??= await this.startIteration(context, item, target);
      return sessions.iteration;
    };
    try {
      const repos = await this.prepare(project, lane, branch, target);
      if (repos.every(entry => entry.commits === 0)) {
        await this.finishMerged(context, item, repos, null);
        return [];
      }
      const ready = await this.verified(context, lane, item, repos, session);
      const attempt =
        ready === null ? 'awaiting' : await this.fastForward(context, item, ready, target);
      if (attempt === 'merged' && ready !== null) {
        await this.finishMerged(context, item, ready, sessions.iteration);
        if (sessions.iteration) recordCost(sessions.iteration.costUsd, false);
        return ready.filter(entry => entry.commits > 0).map(entry => entry.repo);
      }
      if (sessions.iteration)
        await this.finishIteration(
          context,
          sessions.iteration,
          recordCost,
          attempt === 'failed' ? (this.progress.get(item.id)?.reason ?? null) : null,
        );
      return null;
    } catch (error) {
      // Перебазирование не остаётся висеть в копии очереди: следующая ветка начнёт с чистой копии
      for (const repo of project.config.repos)
        await this.deps.git.rebaseAbort(lane.repoDir(repo)).catch(() => undefined);
      const reason = error instanceof Error ? error.message : String(error);
      if (sessions.iteration)
        await this.finishIteration(context, sessions.iteration, recordCost, reason);
      // Стоп цикла посреди слияния — не сбой ветки: она останется в очереди
      if (context.signal.aborted) {
        this.setProgress(item, { step: 'queued', reason: null, verified: null });
        context.publishMerges();
        throw error;
      }
      await this.fail(context, item, reason);
      return null;
    }
  }

  // Ветка в каждом репозитории: где она отличается от основной, копия очереди встаёт на её голову и перебазируется
  private async prepare(
    project: Project,
    lane: SlotProject,
    branch: string,
    target: string,
  ): Promise<RepoMerge[]> {
    const repos: RepoMerge[] = [];
    for (const repo of project.config.repos) {
      const source = project.sourceDir(repo);
      const copy = lane.repoDir(repo);
      const targetHead = await this.deps.git.resolve(source, target);
      if (!targetHead) throw new Error(t('journal:merge.noTarget', { target, repo: repo.name }));
      const branchHead = (await this.deps.git.branchExists(source, branch))
        ? await this.deps.git.resolve(source, branch)
        : null;
      const commits = branchHead
        ? await this.deps.git.countCommits(source, targetHead, branchHead)
        : 0;
      repos.push({
        repo,
        source,
        copy,
        target: targetHead,
        head: branchHead ?? targetHead,
        commits,
      });
    }
    return repos;
  }

  // Ветка, перебазированная на основную и проверенная; null — ждёт кнопки человека (ручное слияние)
  private async verified(
    context: RunContext,
    lane: SlotProject,
    item: BacklogItemRecord,
    repos: RepoMerge[],
    iteration: () => Promise<Iteration>,
  ): Promise<RepoMerge[] | null> {
    const project = context.project;
    const commits = repos.reduce((sum, entry) => sum + entry.commits, 0);
    const cached = this.progress.get(item.id)?.verified ?? null;
    let ready: RepoMerge[];
    if (cached && sameTargets(cached, repos)) {
      ready = cached;
    } else {
      this.setProgress(item, { step: 'rebasing', reason: null, commits, verified: null });
      context.publishMerges();
      ready = [];
      for (const entry of repos) {
        if (entry.commits === 0) {
          ready.push(entry);
          continue;
        }
        await this.deps.git.checkoutDetached(entry.copy, entry.head);
        const rebased = await this.deps.git.rebase(entry.copy, entry.target);
        if (!rebased.ok) {
          this.setProgress(item, { step: 'resolving', reason: null });
          context.publishMerges();
          await context.log(
            'warn',
            t('journal:merge.conflict', {
              title: item.title,
              repo: entry.repo.name,
              files: rebased.conflicts.slice(0, 10).join(', '),
            }),
          );
          await this.resolve(context, item, entry, rebased.conflicts, await iteration());
        }
        ready.push({ ...entry, head: await this.deps.git.head(entry.copy) });
      }
      this.setProgress(item, { step: 'verifying', reason: null });
      context.publishMerges();
      await this.check(context, lane, item, ready, iteration);
      ready = await Promise.all(
        ready.map(async entry => ({
          ...entry,
          head: entry.commits === 0 ? entry.head : await this.deps.git.head(entry.copy),
        })),
      );
      this.setProgress(item, { step: 'verifying', reason: null, verified: ready });
    }
    if (project.config.parallel.merge === 'manual' && !this.approved.has(item.id)) {
      this.setProgress(item, { step: 'awaiting', reason: null });
      context.publishMerges();
      await context.log('info', t('journal:merge.awaiting', { title: item.title }));
      this.deps.notifier.notify(
        t('journal:merge.awaitingTitle', { project: project.name }),
        item.title,
        () => this.deps.openProject(project.id),
      );
      return null;
    }
    return ready;
  }

  // Конфликт перебазирования решает агент в копии очереди: доводит перебазирование до конца. Не довёл — сбой
  private async resolve(
    context: RunContext,
    item: BacklogItemRecord,
    entry: RepoMerge,
    conflicts: string[],
    iteration: Iteration,
  ): Promise<void> {
    const project = context.project;
    const profile = this.deps.profiles.select(project.config, null, 'fix');
    const prompt =
      t('prompts:merge.conflict', {
        title: item.title,
        branch: item.branch ?? '',
        repo: entry.repo.name,
        dir: entry.copy,
        files: conflicts.map(file => `- ${file}`).join('\n'),
      }) + protectedPathsAddendum(project.config.protectedPaths);
    const outcome = await this.deps.sessions.run(context, {
      iteration,
      profile,
      prompt,
      logPath: this.deps.files.iterationLogPath(
        project,
        iteration.number,
        `-merge-${entry.repo.name}`,
      ),
      heads: [{ repo: entry.repo, dir: entry.copy, head: entry.target }],
    });
    context.throwIfAborted();
    if (outcome === 'stopped') throw new Error(t('journal:merge.stoppedResolving'));
    if (await this.deps.git.rebaseInProgress(entry.copy)) {
      await this.deps.git.rebaseAbort(entry.copy);
      throw new Error(t('journal:merge.unresolved', { repo: entry.repo.name }));
    }
    if ((await this.deps.git.dirtyFiles(entry.copy)).length > 0)
      throw new Error(t('journal:merge.dirtyAfterResolve', { repo: entry.repo.name }));
    await context.log('info', t('journal:merge.resolved', { repo: entry.repo.name }));
  }

  // Проверки на перебазированной ветке; красную чинят короткие сессии, как в итерации. Не вышло — сбой
  private async check(
    context: RunContext,
    lane: SlotProject,
    item: BacklogItemRecord,
    repos: RepoMerge[],
    iteration: () => Promise<Iteration>,
  ): Promise<void> {
    const project = context.project;
    const heads: RepoHead[] = repos
      .filter(entry => entry.commits > 0)
      .map(entry => ({ repo: entry.repo, dir: entry.copy, head: entry.target }));
    let result = await this.deps.verification.verify(
      lane,
      heads,
      context.baselines,
      context.signal,
    );
    context.throwIfAborted();
    for (
      let attempt = 1;
      result.reason && attempt <= project.config.loop.fixAttempts;
      attempt += 1
    ) {
      const current = await iteration();
      current.recordFixAttempt();
      await context.saveIteration(current);
      await context.log(
        'warn',
        t('journal:merge.fixAttempt', {
          title: item.title,
          attempt,
          reason: result.reason.split('\n')[0] ?? '',
        }),
      );
      const fixTemplate = (await this.deps.files.read(project, 'fixPrompt')).content;
      const prompt =
        `${this.deps.prompts.render(fixTemplate, lane)}\n` +
        `${t('prompts:merge.fixContext', { title: item.title })}\n\`\`\`\n${result.reason}\n\`\`\`\n` +
        protectedPathsAddendum(project.config.protectedPaths);
      const outcome = await this.deps.sessions.run(context, {
        iteration: current,
        profile: this.deps.profiles.select(project.config, null, 'fix'),
        prompt,
        logPath: this.deps.files.iterationLogPath(project, current.number, `-fix${attempt}`),
        heads,
      });
      context.throwIfAborted();
      if (outcome === 'stopped') throw new Error(t('journal:merge.stoppedResolving'));
      result = await this.deps.verification.verify(lane, heads, context.baselines, context.signal);
      context.throwIfAborted();
    }
    if (result.reason) throw new Error(t('journal:merge.checksFailed', { reason: result.reason }));
  }

  // Перемотка основной ветки всех репозиториев. Основная ветка двинулась с перебазирования (человек закоммитил
  // в папке проекта) — ветка встаёт в очередь заново и перебазируется снова
  private async fastForward(
    context: RunContext,
    item: BacklogItemRecord,
    repos: RepoMerge[],
    target: string,
  ): Promise<Attempt> {
    this.setProgress(item, { step: 'merging', reason: null });
    context.publishMerges();
    const moving = repos.filter(entry => entry.commits > 0);
    for (const entry of moving) {
      if ((await this.deps.git.resolve(entry.source, target)) !== entry.target) {
        this.setProgress(item, { step: 'queued', reason: null, verified: null });
        await context.log('info', t('journal:merge.targetMoved', { title: item.title }));
        return 'retry';
      }
    }
    const done: RepoMerge[] = [];
    for (const entry of moving) {
      try {
        await this.deps.git.fastForward(entry.source, target, entry.target, entry.head);
        done.push(entry);
      } catch (error) {
        for (const back of done)
          await this.deps.git
            .rewind(back.source, target, back.head, back.target)
            .catch(() => undefined);
        const reason = error instanceof Error ? error.message : String(error);
        await this.fail(
          context,
          item,
          t('journal:merge.ffFailed', { repo: entry.repo.name, reason }),
        );
        return 'failed';
      }
    }
    return 'merged';
  }

  private async finishMerged(
    context: RunContext,
    item: BacklogItemRecord,
    repos: RepoMerge[],
    iteration: Iteration | null,
  ): Promise<void> {
    const branch = item.branch;
    // Ветка задачи указывает на слитый результат: её история совпадает с основной веткой
    if (branch)
      for (const entry of repos)
        if (entry.commits > 0) await this.deps.git.pointBranch(entry.source, branch, entry.head);
    await this.deps.backlog.update(item.id, { merge: 'merged' });
    this.progress.delete(item.id);
    this.approved.delete(item.id);
    const commits = repos.reduce((sum, entry) => sum + entry.commits, 0);
    if (iteration) {
      const list: IterationCommit[] = (
        await Promise.all(
          repos
            .filter(entry => entry.commits > 0)
            .map(async entry =>
              (await this.deps.git.commitsSince(entry.source, entry.target)).map(commit => ({
                ...commit,
                repo: entry.repo.name,
              })),
            ),
        )
      ).flat();
      iteration.finish('committed', context.now(), { commits: list });
      await context.saveIteration(iteration);
    }
    context.publishMerges();
    await context.log(
      'info',
      commits > 0
        ? t('journal:merge.merged', { title: item.title, count: commits })
        : t('journal:merge.nothing', { title: item.title }),
    );
  }

  private async finishIteration(
    context: RunContext,
    iteration: Iteration,
    recordCost: (costUsd: number, failed: boolean) => void,
    reason: string | null,
  ): Promise<void> {
    if (!iteration.isRunning) return;
    iteration.finish(reason ? 'rolled-back' : 'empty', context.now(), {
      reason: reason ?? t('journal:merge.laterReason'),
    });
    await context.saveIteration(iteration);
    recordCost(iteration.costUsd, reason !== null);
  }

  // Ветка не слилась: задача остаётся сделанной, её ветка и коммиты целы; решает человек — повторить или убрать
  private async fail(context: RunContext, item: BacklogItemRecord, reason: string): Promise<void> {
    await this.deps.backlog.update(item.id, { merge: 'failed' });
    this.setProgress(item, { step: 'failed', reason, verified: null });
    this.approved.delete(item.id);
    context.publishMerges();
    await context.log(
      'error',
      t('journal:merge.failed', { title: item.title, reason: firstLine(reason) }),
    );
    this.deps.notifier.notify(
      t('journal:merge.failedTitle', { project: context.project.name }),
      `${item.title}: ${firstLine(reason)}`,
      () => this.deps.openProject(context.project.id),
    );
  }

  // Повтор после сбоя или решения человека: ветка снова в очереди
  public reset(itemId: string): void {
    this.progress.delete(itemId);
  }

  // Сессии агента при слиянии — своя итерация вида merge: расход и журнал видны в «Ходе»
  private async startIteration(
    context: RunContext,
    item: BacklogItemRecord,
    target: string,
  ): Promise<Iteration> {
    const project = context.project;
    const profile = this.deps.profiles.select(project.config, null, 'fix');
    const iteration = Iteration.start(
      {
        id: randomUUID(),
        projectId: project.id,
        number: await context.nextIterationNumber(),
        kind: 'merge',
        task: item.title,
        work: await this.deps.backlog.iterationWork(item, null, null),
        model: profile.model,
        effort: profile.effort,
        branch: target,
        startedAt: context.now(),
      },
      {},
    );
    context.run.beginIteration(iteration.number, item.title, 'merge');
    await context.saveIteration(iteration);
    return iteration;
  }

  private setProgress(
    item: BacklogItemRecord,
    patch: Partial<Progress> & Pick<Progress, 'step' | 'reason'>,
  ): void {
    const current = this.progress.get(item.id);
    this.progress.set(item.id, {
      step: patch.step,
      reason: patch.reason,
      commits: patch.commits ?? current?.commits ?? 0,
      verified: patch.verified !== undefined ? patch.verified : (current?.verified ?? null),
    });
  }

  private view(item: BacklogItemRecord, target: string | null): MergeEntryView {
    const progress = this.progress.get(item.id);
    return {
      id: item.id,
      itemId: item.id,
      title: item.title,
      branch: item.branch ?? '',
      target: target ?? '',
      step: item.merge === 'failed' ? 'failed' : (progress?.step ?? 'queued'),
      reason:
        progress?.reason ?? (item.merge === 'failed' ? t('journal:merge.failedUnknown') : null),
      commits: progress?.commits ?? 0,
      queuedAt: item.finishedAt ?? item.createdAt,
    };
  }
}

function sameTargets(cached: RepoMerge[], fresh: RepoMerge[]): boolean {
  return (
    cached.length === fresh.length &&
    cached.every((entry, index) => {
      const other = fresh[index];
      return (
        other !== undefined && other.target === entry.target && other.commits === entry.commits
      );
    })
  );
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}
