import type { LoopSettings } from '@shared/project-config';

import { t } from '../../../../shared/i18n';

export interface RunSpending {
  iterations: number;
  costUsd: number;
}

// Лимиты одного запуска: цикл останавливается сам, дойдя до числа итераций или расхода. 0 — без лимита
export class RunBudgetPolicy {
  public exhausted(spent: RunSpending, settings: LoopSettings): string | null {
    if (settings.maxIterationsPerRun > 0 && spent.iterations >= settings.maxIterationsPerRun) {
      return t('journal:budget.iterations', { count: settings.maxIterationsPerRun });
    }
    if (settings.maxCostPerRunUsd > 0 && spent.costUsd >= settings.maxCostPerRunUsd) {
      return t('journal:budget.cost', { cost: settings.maxCostPerRunUsd });
    }
    return null;
  }
}
