import { t } from '../../../shared/i18n';

// Шаблоны промптов нового проекта на языке интерфейса. Подстановки ({{repos}}, {{checks}} и др.) остаются в тексте:
// их заполняет PromptRenderer цикла
export function defaultPrompt(): string {
  return t('prompts:projectPrompt');
}

export function defaultFixPrompt(): string {
  return t('prompts:projectFixPrompt');
}

// Начальный текст поля задач в мастере проекта: строки «- [ ] …» станут задачами бэклога в базе
export const DEFAULT_BACKLOG = '';
