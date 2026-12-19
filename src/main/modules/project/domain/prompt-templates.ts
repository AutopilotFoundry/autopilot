import type { ProjectKind } from '@shared/content';

import { t } from '../../../shared/i18n';

// Шаблоны промптов нового проекта на языке интерфейса. Подстановки ({{repos}}, {{checks}} и др.) остаются в тексте:
// их заполняет PromptRenderer цикла
export function defaultPrompt(kind: ProjectKind): string {
  return kind === 'content' ? t('prompts:contentPrompt') : t('prompts:projectPrompt');
}

export function defaultFixPrompt(kind: ProjectKind): string {
  return kind === 'content' ? t('prompts:contentFixPrompt') : t('prompts:projectFixPrompt');
}

// Начальный текст поля задач в мастере проекта: строки «- [ ] …» станут задачами бэклога в базе
export const DEFAULT_BACKLOG = '';
