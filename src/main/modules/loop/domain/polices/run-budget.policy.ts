import type { LoopSettings } from '@shared/project-config';

export interface RunSpending {
  iterations: number;
  costUsd: number;
}

// Лимиты одного запуска: цикл останавливается сам, дойдя до числа итераций или расхода. 0 — без лимита
export class RunBudgetPolicy {
  public exhausted(spent: RunSpending, settings: LoopSettings): string | null {
    if (settings.maxIterationsPerRun > 0 && spent.iterations >= settings.maxIterationsPerRun) {
      return `Достигнут лимит запуска: ${settings.maxIterationsPerRun} итераций`;
    }
    if (settings.maxCostPerRunUsd > 0 && spent.costUsd >= settings.maxCostPerRunUsd) {
      return `Достигнут лимит расхода запуска: $${settings.maxCostPerRunUsd}`;
    }
    return null;
  }
}
