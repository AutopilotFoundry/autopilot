import type { ZodIssue } from 'zod';

import { validation } from './en/validation';
import { t } from './instance';

export type ValidationKey = keyof typeof validation;

// Схемы общие для процессов и создаются при загрузке модуля, раньше выбора языка. Поэтому сообщение схемы —
// ключ с меткой, а текст на языке интерфейса получается при показе (issueText)
const MARK = 'validation:';

export function v(key: ValidationKey): string {
  return `${MARK}${key}`;
}

function isValidationKey(value: string): value is ValidationKey {
  return Object.hasOwn(validation, value);
}

// Текст одной ошибки схемы: свои сообщения — по ключу, границы — с числом, остальное — общим словом
export function issueText(issue: ZodIssue): string {
  if (issue.message.startsWith(MARK)) {
    const key = issue.message.slice(MARK.length);
    if (isValidationKey(key)) return t(`validation:${key}`);
  }
  switch (issue.code) {
    case 'too_small':
      return t('validation:tooSmall', { minimum: String(issue.minimum) });
    case 'too_big':
      return t('validation:tooBig', { maximum: String(issue.maximum) });
    case 'invalid_type':
      return issue.received === 'undefined' ? t('validation:required') : t('validation:invalid');
    default:
      return t('validation:invalid');
  }
}

// Ошибка с путём поля: «repos.0.name — …»
export function issueWithPath(issue: ZodIssue): string {
  const path = issue.path.join('.');
  const message = issueText(issue);
  return path ? t('validation:issue', { path, message }) : message;
}
