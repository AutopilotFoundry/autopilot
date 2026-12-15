import { z } from 'zod';

// Бэклог в базе: задача — законченная возможность (фича) с требованиями продакт-менеджера и ходом приёмки,
// внутри — подзадачи, по одной на итерацию агента. Сделанное и заблокированное остаётся в базе историей

export const TASK_STATUSES = ['open', 'done', 'blocked'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// Кто завёл: человек, агент, продакт-менеджер (подзадачи из требований), техревью и приёмка (возвраты), перенос
export const TASK_ORIGINS = ['human', 'agent', 'pm', 'review', 'acceptance', 'import'] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

export interface Requirement {
  id: string;
  text: string;
}

export interface SubtaskRecord {
  id: string;
  itemId: string;
  title: string;
  body: string;
  tags: string[];
  status: TaskStatus;
  origin: TaskOrigin;
  position: number;
  // Что сделано или почему заблокирована
  note: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface BacklogItemRecord {
  id: string;
  projectId: string;
  title: string;
  body: string;
  tags: string[];
  status: TaskStatus;
  origin: TaskOrigin;
  position: number;
  note: string | null;
  // Требования продакт-менеджера: зачем задача цели проекта, что значит «готово», что не входит
  specced: boolean;
  goal: string;
  requirements: Requirement[];
  outOfScope: string[];
  // Ветка задачи: имя предлагает продакт-менеджер или цикл по названию, создаётся при первой работе над задачей
  branch: string | null;
  // Приёмка: возвраты у техревью и продакт-менеджера свои, что вернули в прошлом круге
  reviewReturns: number;
  pmReturns: number;
  lastReturned: string[];
  // Коммиты, с которых началась задача, до которых её уже смотрел техревьюер и продакт-менеджер, по репозиториям
  bases: Record<string, string>;
  reviewed: Record<string, string>;
  accepted: Record<string, string>;
  createdAt: string;
  finishedAt: string | null;
  subtasks: SubtaskRecord[];
}

// Новая задача или подзадача: из окна, Telegram, обсуждения, переноса и от агента
export const taskDraftSchema = z.object({
  title: z.string().trim().min(1).max(500),
  body: z.string().max(8000).default(''),
  tags: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\w-]+$/)
        .max(40),
    )
    .max(10)
    .default([]),
});
export type TaskDraft = z.infer<typeof taskDraftSchema>;

export const TASK_PLACES = ['top', 'bottom'] as const;
export type TaskPlace = (typeof TASK_PLACES)[number];

// Команды агента: `autopilot task <команда>` в сессии цикла. Ответ — короткий текст для агента
export const AGENT_TASK_COMMANDS = [
  'show',
  'done',
  'split',
  'block',
  'add',
  'list',
  'search',
] as const;
export type AgentTaskCommand = (typeof AGENT_TASK_COMMANDS)[number];

export const agentTaskRequestSchema = z.object({
  token: z.string().min(16).max(200),
  command: z.enum(AGENT_TASK_COMMANDS),
  // Текст команды (заметка, причина, запрос поиска) или JSON подзадач и задач для split и add
  text: z.string().max(60_000).default(''),
});
export type AgentTaskRequest = z.infer<typeof agentTaskRequestSchema>;

// Поиск по задачам: все слова запроса встречаются в текстах, без учёта регистра. Сравнение в коде, а не LIKE в SQLite:
// LIKE не сводит регистр кириллицы
export function matchesQuery(query: string, texts: (string | null)[]): boolean {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .filter(word => word.length > 0);
  if (words.length === 0) return true;
  const haystack = texts.join('\n').toLowerCase();
  return words.every(word => haystack.includes(word));
}

// Тексты задачи для поиска: название, описание, заметка, метки и подзадачи
export function itemSearchTexts(item: BacklogItemRecord): string[] {
  return [
    item.title,
    item.body,
    item.note ?? '',
    item.tags.join(' '),
    ...item.subtasks.map(subtask => subtask.title),
  ];
}
