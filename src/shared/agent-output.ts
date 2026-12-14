import { z } from 'zod';

// Схемы для ответов агента: лишнее обрезается, а не роняет разбор. Слишком длинный ответ — не повод потерять
// вердикт, находки или настройку целиком

export function clippedText(max: number) {
  return z
    .string()
    .trim()
    .transform(text => (text.length > max ? `${text.slice(0, max - 1)}…` : text));
}

export function cappedList<T extends z.ZodTypeAny>(item: T, max: number) {
  return z.array(item).transform(items => items.slice(0, max));
}
