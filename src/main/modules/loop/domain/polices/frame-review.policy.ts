import { z } from 'zod';

import type { ContentSettings } from '@shared/content';

import { t } from '../../../../shared/i18n';

const verdictSchema = z.object({
  score: z.number().min(0).max(10),
  issues: z.array(z.string()).default([]),
});
export type FrameVerdict = z.infer<typeof verdictSchema>;

// Сценарий в промпте оценщика обрезается: ему нужен смысл эпизода, а не весь текст
const SCRIPT_CHARS = 3000;

// Оценка кадров ролика моделью: промпт по критериям проекта и разбор JSON ответа
export class FrameReviewPolicy {
  public prompt(quality: ContentSettings['quality'], script: string): string {
    return t('review:frames.prompt', {
      criteria: quality.criteria.map(criterion => `- ${criterion}`).join('\n'),
      script: script.trim()
        ? t('review:frames.script', { script: script.trim().slice(0, SCRIPT_CHARS) })
        : '',
      minScore: quality.minScore,
    });
  }

  // JSON блок ответа; null — ответ не по форме
  public parse(answer: string): FrameVerdict | null {
    const block = /```(?:json)?\s*([\s\S]*?)```/.exec(answer)?.[1] ?? answer;
    const start = block.indexOf('{');
    const end = block.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      const parsed = verdictSchema.safeParse(JSON.parse(block.slice(start, end + 1)));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  public passes(verdict: FrameVerdict, quality: ContentSettings['quality']): boolean {
    return verdict.score >= quality.minScore;
  }
}
