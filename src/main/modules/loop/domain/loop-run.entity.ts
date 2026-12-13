import type { ActiveTool, LoopPhase, LoopStatus } from '@shared/loop';

import { DomainError } from '../../../shared/domain-error';

import type { RunSpending } from './polices/run-budget.policy';

// Запуск цикла одного проекта: фаза, мягкий стоп, неудачи подряд и расход запуска
export class LoopRun {
  private status: LoopStatus;
  private spending: RunSpending = { iterations: 0, costUsd: 0 };
  // Почему цикл сам запросил остановку; при стопе человеком пусто
  private stopCause: string | null = null;

  public constructor(projectId: string) {
    this.status = {
      projectId,
      phase: 'stopped',
      stopRequested: false,
      iteration: null,
      task: null,
      branch: null,
      consecutiveFails: 0,
      resumeAt: null,
      startedAt: null,
      message: null,
      activeTool: null,
    };
  }

  public get isActive(): boolean {
    return this.status.phase !== 'stopped';
  }

  public get stopRequested(): boolean {
    return this.status.stopRequested;
  }

  public get consecutiveFails(): number {
    return this.status.consecutiveFails;
  }

  public get branch(): string | null {
    return this.status.branch;
  }

  public get stopReason(): string | null {
    return this.stopCause;
  }

  public get spent(): RunSpending {
    return { ...this.spending };
  }

  public snapshot(): LoopStatus {
    return { ...this.status };
  }

  // Продолженный после падения запуск сохраняет время начала и расход: лимиты считаются от настоящего старта
  public begin(at: string, resumed: { startedAt: string; spending: RunSpending } | null): void {
    if (this.isActive) throw new DomainError('loop-active', 'Цикл уже запущен');
    this.spending = resumed ? { ...resumed.spending } : { iterations: 0, costUsd: 0 };
    this.stopCause = null;
    this.status = {
      ...this.status,
      phase: 'starting',
      stopRequested: false,
      consecutiveFails: 0,
      startedAt: resumed?.startedAt ?? at,
      resumeAt: null,
      message: null,
      iteration: null,
      task: null,
    };
  }

  public onBranch(branch: string | null): void {
    this.status.branch = branch;
  }

  public enter(phase: Exclude<LoopPhase, 'stopped'>, resumeAt: string | null = null): void {
    this.status.phase = phase;
    this.status.resumeAt = resumeAt;
  }

  public beginIteration(number: number, task: string | null): void {
    this.status.iteration = number;
    this.status.task = task;
    this.enter('working');
  }

  public recordIteration(costUsd: number, countsAsFailure: boolean): void {
    this.spending.iterations += 1;
    this.spending.costUsd += costUsd;
    this.status.consecutiveFails = countsAsFailure ? this.status.consecutiveFails + 1 : 0;
  }

  // Вызовы инструментов идут и параллельно: прибор показывает последний начатый, пока не завершены все
  private openTools = 0;

  public toolStarted(tool: ActiveTool): void {
    this.openTools += 1;
    this.status.activeTool = tool;
  }

  public toolFinished(): void {
    this.openTools = Math.max(0, this.openTools - 1);
    if (this.openTools === 0) this.status.activeTool = null;
  }

  public clearTools(): void {
    this.openTools = 0;
    this.status.activeTool = null;
  }

  public requestStop(reason: string | null = null): void {
    this.status.stopRequested = true;
    this.stopCause = reason;
  }

  public cancelStop(): void {
    if (this.status.phase === 'stopping')
      throw new DomainError('loop-stopping', 'Цикл уже останавливается');
    this.status.stopRequested = false;
    this.stopCause = null;
  }

  public end(message: string | null): void {
    this.clearTools();
    this.status = {
      ...this.status,
      phase: 'stopped',
      stopRequested: false,
      resumeAt: null,
      task: null,
      message,
      activeTool: null,
    };
  }
}
