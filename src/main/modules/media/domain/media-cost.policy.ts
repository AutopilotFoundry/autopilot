import type { ContentSettings, GeneratorSettings } from '@shared/content';
import type { MediaRequest } from '@shared/media';

export type BudgetVerdict =
  { ok: true } | { ok: false; limit: 'episode' | 'day'; spent: number; max: number };

// Цена генерации и бюджет. API провайдеров цену заранее не сообщают, поэтому она берётся из настроек генератора:
// params.priceUsd — за запрос, params.pricePerSecondUsd — за секунду клипа, голоса или музыки
export class MediaCostPolicy {
  public estimate(generator: GeneratorSettings, request: MediaRequest): number {
    const perCall = numberParam(generator.params.priceUsd);
    const perSecond = numberParam(generator.params.pricePerSecondUsd);
    return perCall + perSecond * (request.seconds ?? 0);
  }

  // Хватит ли бюджета на ещё одну генерацию: 0 в настройках — без ограничения
  public check(
    costs: ContentSettings['costs'],
    spent: { episode: number; day: number },
    next: number,
  ): BudgetVerdict {
    if (costs.maxPerVideoUsd > 0 && spent.episode + next > costs.maxPerVideoUsd)
      return { ok: false, limit: 'episode', spent: spent.episode, max: costs.maxPerVideoUsd };
    if (costs.maxPerDayUsd > 0 && spent.day + next > costs.maxPerDayUsd)
      return { ok: false, limit: 'day', spent: spent.day, max: costs.maxPerDayUsd };
    return { ok: true };
  }

  // Начало суток по местному времени: дневной бюджет обнуляется в полночь
  public dayStart(now: Date): string {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.toISOString();
  }
}

function numberParam(value: string | number | boolean | undefined): number {
  if (typeof value === 'number') return Math.max(value, 0);
  if (typeof value === 'string') {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? Math.max(parsed, 0) : 0;
  }
  return 0;
}
