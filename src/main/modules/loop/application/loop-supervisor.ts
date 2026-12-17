import type { RepoTreeState } from '@shared/api';
import type {
  LoopStatus,
  MergeAction,
  MergeEntryView,
  SlotEnvironmentAction,
  SlotEnvironmentView,
  SteerMode,
  StopMode,
  StopSource,
} from '@shared/loop';
import type { ReviewScopeKind } from '@shared/project-config';
import type { HumanCheckAction } from '@shared/tasks';

import type { GitClient } from '../../../platform/git/git.client';
import { processCommand, terminateTree } from '../../../platform/process/process-tree';
import { DomainError } from '../../../shared/domain-error';
import { formatDate, t } from '../../../shared/i18n';
import type { IterationRepositoryPort } from '../../iteration';
import type { ProjectService } from '../../project';
import { LoopRun } from '../domain/loop-run.entity';

import { LoopEngine } from './loop-engine';
import type { LoopEngineDeps } from './loop-engine';
import type { RollbackService } from './rollback.service';

export interface LoopSupervisorDeps {
  engine: LoopEngineDeps;
  projects: ProjectService;
  iterations: IterationRepositoryPort;
  git: GitClient;
  rollback: RollbackService;
}

// Циклы всех проектов: каждый крутится независимо, состояние живёт в памяти процесса
export class LoopSupervisor {
  private readonly engines = new Map<string, LoopEngine>();

  public constructor(private readonly deps: LoopSupervisorDeps) {}

  public status(projectId: string): LoopStatus {
    return this.engines.get(projectId)?.status ?? new LoopRun(projectId).snapshot();
  }

  public isActive(projectId: string): boolean {
    return this.engines.get(projectId)?.isActive ?? false;
  }

  public activeCount(): number {
    return [...this.engines.values()].filter(engine => engine.isActive).length;
  }

  public start(projectId: string, allowDirty: boolean): Promise<LoopStatus> {
    return this.engine(projectId).start({
      allowDirty,
      once: null,
      reviewScope: 'new',
      resume: null,
    });
  }

  public planOnce(projectId: string, allowDirty: boolean): Promise<LoopStatus> {
    return this.engine(projectId).start({
      allowDirty,
      once: 'plan',
      reviewScope: 'new',
      resume: null,
    });
  }

  // Ревью по кнопке: в идущем цикле — перед следующей итерацией, в стоящем — разовым запуском
  public async reviewOnce(
    projectId: string,
    allowDirty: boolean,
    scope: ReviewScopeKind,
  ): Promise<LoopStatus> {
    const engine = this.engine(projectId);
    if (engine.isActive) return engine.requestReview(scope);
    return engine.start({ allowDirty, once: 'review', reviewScope: scope, resume: null });
  }

  public abortIteration(projectId: string, slot: number | null = null): LoopStatus {
    return this.engine(projectId).abortIteration(slot);
  }

  public setSlotPaused(projectId: string, slot: number, paused: boolean): LoopStatus {
    return this.engine(projectId).setSlotPaused(slot, paused);
  }

  public steer(
    projectId: string,
    text: string,
    mode: SteerMode,
    slot: number | null = null,
  ): LoopStatus {
    return this.engine(projectId).steer(text, mode, slot);
  }

  public decideCheck(
    projectId: string,
    pass: boolean,
    text: string,
    slot: number | null = null,
  ): LoopStatus {
    return this.engine(projectId).decideCheck(pass, text, slot);
  }

  public resolveCheck(
    projectId: string,
    itemId: string,
    action: HumanCheckAction,
    comment: string,
  ): Promise<void> {
    return this.engine(projectId).resolveCheck(itemId, action, comment);
  }

  public merges(projectId: string): Promise<MergeEntryView[]> {
    return this.engine(projectId).merges();
  }

  public mergeAction(projectId: string, itemId: string, action: MergeAction): Promise<LoopStatus> {
    return this.engine(projectId).mergeAction(itemId, action);
  }

  // Удалить копии репозиториев параллельной работы: место на диске; ветки и коммиты остаются. Окружения на
  // копиях гасятся до удаления
  public async removeWorktrees(projectId: string): Promise<number> {
    if (this.isActive(projectId))
      throw new DomainError('loop-active', t('errors:loopActiveWorkdirs'));
    const { environments, pool } = this.deps.engine.parallel;
    await environments.stopAll(projectId);
    const removed = await pool.removeAll(await this.deps.projects.get(projectId));
    environments.copiesChanged(projectId);
    return removed;
  }

  public async environments(projectId: string): Promise<SlotEnvironmentView[]> {
    return this.deps.engine.parallel.environments.views(await this.deps.projects.get(projectId));
  }

  // Окружение слота кнопкой человека. Подъём идёт в фоне: ответ приходит сразу, ход и сбой окно видит
  // событием environments. Посреди запуска окружение встаёт на копию и порты его слота, без запуска — на копию
  // как она есть. Поднятое человеком живёт, пока его не погасят
  public async environmentAction(
    projectId: string,
    slot: number,
    action: SlotEnvironmentAction,
  ): Promise<SlotEnvironmentView[]> {
    const { environments, pool } = this.deps.engine.parallel;
    const project = await this.deps.projects.get(projectId);
    const current = (await environments.views(project)).find(view => view.slot === slot);
    if (current?.state === 'starting' || current?.state === 'stopping')
      throw new DomainError('slot-env-busy', t('errors:slotEnvBusy', { slot }));
    if (action === 'stop') {
      void environments.stop(projectId, slot);
      return environments.views(project);
    }
    if (!project.config.parallel.start.trim())
      throw new DomainError('slot-env-command', t('errors:slotEnvNoCommand'));
    const bound =
      this.engines.get(projectId)?.slotProject(slot) ?? (await pool.attach(project, slot));
    // Сбой подъёма реестр запоминает для карточки слота
    environments.start(bound, true, new AbortController().signal).catch(() => undefined);
    return environments.views(project);
  }

  // Выход из приложения: окружения всех слотов гасятся своими командами
  public stopEnvironments(): Promise<void> {
    return this.deps.engine.parallel.environments.stopAll();
  }

  public stop(projectId: string, mode: StopMode, source: StopSource = 'window'): LoopStatus {
    return this.engine(projectId).requestStop(mode, source);
  }

  public cancelStop(projectId: string): LoopStatus {
    return this.engine(projectId).cancelStop();
  }

  public skipPause(projectId: string): LoopStatus {
    return this.engine(projectId).skipPause();
  }

  public stopAll(mode: StopMode): void {
    for (const engine of this.engines.values()) engine.requestStop(mode, 'quit');
  }

  // Восстановление после падения приложения: процессы агентов оборванных итераций добиваются,
  // итерации получают итог «оборвано», а запуски из журнала продолжаются в своих ветках
  public async recoverAfterCrash(): Promise<string[]> {
    const notes: string[] = [];
    for (const iteration of await this.deps.iterations.findRunning()) {
      const pid = iteration.agentPid;
      if (
        pid !== null &&
        (await this.isAgentProcess(pid, iteration.projectId)) &&
        terminateTree(pid, true)
      ) {
        notes.push(t('journal:supervisor.orphanStopped', { number: iteration.number, pid }));
      }
      iteration.finish('interrupted', new Date().toISOString(), {
        reason: t('journal:supervisor.appClosed'),
      });
      await this.deps.iterations.save(iteration);
    }
    for (const run of await this.deps.engine.journal.list()) {
      try {
        await this.engine(run.projectId).start({
          allowDirty: true,
          once: null,
          reviewScope: 'new',
          resume: run,
        });
        notes.push(t('journal:supervisor.resumed', { project: run.projectId }));
      } catch (error) {
        await this.deps.engine.journal.remove(run.projectId);
        notes.push(
          t('journal:supervisor.notResumed', {
            project: run.projectId,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }
    return notes;
  }

  public async workingTree(projectId: string): Promise<RepoTreeState[]> {
    const project = await this.deps.projects.get(projectId);
    return Promise.all(
      project.config.repos.map(async repo => {
        const dir = project.repoDir(repo);
        if (!(await this.deps.git.isRepo(dir))) return { repo: repo.name, branch: null, dirty: [] };
        const [branch, dirty] = await Promise.all([
          this.deps.git.currentBranch(dir),
          this.deps.git.dirtyFiles(dir),
        ]);
        return { repo: repo.name, branch, dirty };
      }),
    );
  }

  // Правки, оставленные жёстким стопом, уходят в git stash: работа не теряется, а цикл стартует с чистого дерева
  public async stashDirty(projectId: string): Promise<RepoTreeState[]> {
    if (this.isActive(projectId))
      throw new DomainError('loop-active', t('errors:loopActiveWorkdirs'));
    const project = await this.deps.projects.get(projectId);
    const heads = await Promise.all(
      project.config.repos.map(async repo => {
        const dir = project.repoDir(repo);
        return { repo, dir, head: await this.deps.git.head(dir) };
      }),
    );
    await this.deps.rollback.stashDirty(
      heads,
      t('journal:supervisor.stashStopped', { at: formatDate(new Date()) }),
    );
    return this.workingTree(projectId);
  }

  // Процесс с этим pid — всё ещё агент проекта, а не чужая программа, получившая освободившийся pid
  private async isAgentProcess(pid: number, projectId: string): Promise<boolean> {
    const command = processCommand(pid);
    if (!command) return false;
    const project = await this.deps.projects.get(projectId).catch(() => null);
    const config = project?.maybeConfig;
    if (!config) return false;
    const binary = this.deps.engine.agents.binaryName(config.agent);
    return binary.length > 0 && command.includes(binary);
  }

  private engine(projectId: string): LoopEngine {
    let engine = this.engines.get(projectId);
    if (!engine) {
      engine = new LoopEngine(projectId, this.deps.engine);
      this.engines.set(projectId, engine);
    }
    return engine;
  }
}
