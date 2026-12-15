import type { IterationOutcome } from '@shared/loop';
import type { LoopSettings } from '@shared/project-config';

export interface OutcomeFacts {
  failureReason: string | null;
  committedRepos: number;
  backlogChanged: boolean;
  // Служебная итерация (сверка документации): без правок — не неудача, а «всё актуально»
  upkeep: boolean;
}

export interface OutcomeDecision {
  outcome: Exclude<IterationOutcome, 'running' | 'interrupted'>;
  // Неудачи подряд: успех их сбрасывает, откат и пустая итерация копят
  countsAsFailure: boolean;
  pauseMs: number;
}

// Итог итерации по фактам после проверки: откат, коммиты, правка бэклога или пустой проход
export class IterationOutcomePolicy {
  public decide(facts: OutcomeFacts, settings: LoopSettings): OutcomeDecision {
    if (facts.failureReason) {
      return {
        outcome: 'rolled-back',
        countsAsFailure: true,
        pauseMs: settings.failPauseSec * 1000,
      };
    }
    if (facts.committedRepos > 0)
      return { outcome: 'committed', countsAsFailure: false, pauseMs: 0 };
    if (facts.backlogChanged)
      return { outcome: 'backlog-updated', countsAsFailure: false, pauseMs: 0 };
    if (facts.upkeep) return { outcome: 'empty', countsAsFailure: false, pauseMs: 0 };
    // Ничего не сделано: обычно лимит или ошибка запуска, ждём дольше
    return { outcome: 'empty', countsAsFailure: true, pauseMs: settings.idlePauseMin * 60_000 };
  }
}
