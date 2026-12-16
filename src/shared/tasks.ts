import { z } from 'zod';

// Бэклог в базе: задача — законченная возможность (фича) с требованиями продакт-менеджера и ходом приёмки,
// внутри — подзадачи, по одной на итерацию агента. Сделанное и заблокированное остаётся в базе историей

export const TASK_STATUSES = ['open', 'done', 'blocked'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// Кто завёл: человек, агент, продакт-менеджер (подзадачи из требований), техревью и приёмка (возвраты), перенос
export const TASK_ORIGINS = ['human', 'agent', 'pm', 'review', 'acceptance', 'import'] as const;
export type TaskOrigin = (typeof TASK_ORIGINS)[number];

export const MERGE_STATES = ['pending', 'failed', 'merged'] as const;
export type MergeState = (typeof MERGE_STATES)[number];
// Проверка сделанной задачи человеком: pending — ждёт его решения, accepted — принята; null — проверка не нужна
export const HUMAN_CHECK_STATES = ['pending', 'accepted'] as const;
export type HumanCheckState = (typeof HUMAN_CHECK_STATES)[number];
// Метка задачи, которую после выполнения проверяет человек, при любой глобальной настройке
export const CHECK_TAG = 'check';
export const HUMAN_CHECK_ACTIONS = ['accept', 'return'] as const;
export type HumanCheckAction = (typeof HUMAN_CHECK_ACTIONS)[number];

// Предшественница задачи в порядке «после задачи X»: что о ней видно бэклогу и агенту
export interface ItemHolder {
  id: string;
  title: string;
  status: TaskStatus;
  merge: MergeState | null;
  check: HumanCheckState | null;
  // Что сделано или почему заблокирована: следующей задаче цепочки это контекст («аудит → решения»)
  note: string | null;
}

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
  // Задачи, после которых берётся эта: пока любая из них не сделана (и, при параллельной работе, не слита в основную
  // ветку), задача ждёт. Цепочка «аудит → решения по нему» без подзадач
  after: string[];
  // Слияние ветки сделанной задачи в основную ветку при параллельной работе: pending — ждёт очереди, failed — не
  // слилась (причина в note), merged — слита; null — слияние не нужно (один слот)
  merge: MergeState | null;
  // Проверка человеком: сделанная задача с pending держит задачи «после» неё (а в режиме остановки — весь цикл)
  check: HumanCheckState | null;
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
  // Задачи, после которых берётся эта: id или точное название открытой задачи; prev — предыдущая из того же списка
  after: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
});
// Ссылка на предыдущую задачу того же списка: цепочка «аудит → решения» одним вызовом
export const AFTER_PREVIOUS = 'prev';
// Метка задачи, которая при параллельной работе идёт одна, без соседей в других слотах: всегда, сверх
// эксклюзивных меток настроек
export const SOLO_TAG = 'solo';
// Метка задачи, которой браузер не нужен, даже если другие её метки его дают: она не ждёт очереди к браузеру
// и при параллельной работе идёт рядом с задачами, которые его держат
export const NO_BROWSER_TAG = 'nobrowser';

// Короткий номер задачи для агентов и людей: начало её id, по нему задача находится среди открытых
export const SHORT_TASK_ID = 8;
export function shortTaskId(id: string): string {
  return id.slice(0, SHORT_TASK_ID);
}

// Задача по ссылке агента или человека: полный id, короткий номер (#a1b2c3d4, от 4 знаков, однозначный) или точное
// название без учёта регистра
export function findTaskByRef<T extends { id: string; title: string }>(
  ref: string,
  items: T[],
): T | undefined {
  const text = ref.trim();
  const prefix = text.replace(/^#/, '').toLowerCase();
  const byPrefix =
    prefix.length >= 4 ? items.filter(item => item.id.toLowerCase().startsWith(prefix)) : [];
  return (
    items.find(item => item.id === text) ??
    (byPrefix.length === 1 ? byPrefix[0] : undefined) ??
    items.find(item => item.title.trim().toLowerCase() === text.toLowerCase())
  );
}

// Правка стоящей открытой задачи. id и ссылки after — короткий номер (#a1b2c3d4), полный id или точное название
// открытой задачи. after заменяет порядок целиком ([] — без порядка); solo — идти одной при параллельной работе
// (метка solo); position — место в бэклоге с 1; remove — удалить задачу
export const taskEditSchema = z.object({
  id: z.string().trim().min(1).max(500),
  title: z.string().trim().min(1).max(500).optional(),
  body: z.string().max(8000).optional(),
  tags: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\w-]+$/)
        .max(40),
    )
    .max(10)
    .optional(),
  after: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
  solo: z.boolean().optional(),
  position: z.number().int().min(1).optional(),
  remove: z.boolean().optional(),
});
export type TaskEdit = z.infer<typeof taskEditSchema>;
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
  'edit',
  'list',
  'search',
] as const;
export type AgentTaskCommand = (typeof AGENT_TASK_COMMANDS)[number];

export const agentTaskRequestSchema = z.object({
  token: z.string().min(16).max(200),
  command: z.enum(AGENT_TASK_COMMANDS),
  // Текст команды (заметка, причина, запрос поиска) или JSON подзадач, задач и правок для split, add и edit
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
