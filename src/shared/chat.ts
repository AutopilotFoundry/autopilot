import { z } from 'zod';

import { NOTE_SCOPES } from './loop';
import { TASK_PLACES, taskDraftSchema, taskEditSchema } from './tasks';

// Обсуждение проекта с агентом: разговор о бэклоге, плане и настройках. Агент только читает; всё, что он хочет
// изменить, приходит предложением, и человек применяет его кнопкой

export const CHAT_PROPOSAL_STATUSES = ['pending', 'applied', 'dismissed'] as const;
export type ChatProposalStatus = (typeof CHAT_PROPOSAL_STATUSES)[number];

export const chatProposalSchema = z.discriminatedUnion('kind', [
  // Новые задачи бэклога текстом markdown: встают в начало (top) или в конец. Задачи с названием уже открытой
  // при применении пропускаются, поэтому повторное применение ничего не дублирует
  z.object({
    kind: z.literal('backlog'),
    content: z.string(),
    place: z.enum(TASK_PLACES).default('bottom'),
    status: z.enum(CHAT_PROPOSAL_STATUSES),
  }),
  // Задача с ТЗ: собеседник в роли продакт-менеджера обсудил её с человеком и записал цель, требования, что не
  // входит, и подзадачи. Встаёт в бэклог сразу с требованиями, отдельная сессия требований ей не нужна
  z.object({
    kind: z.literal('task'),
    task: taskDraftSchema,
    goal: z.string().min(1),
    requirements: z.array(z.string().min(1)).min(1),
    outOfScope: z.array(z.string()),
    subtasks: z.array(taskDraftSchema),
    place: z.enum(TASK_PLACES).default('bottom'),
    status: z.enum(CHAT_PROPOSAL_STATUSES),
  }),
  // Правки стоящих задач пачкой: поля, порядок «после», solo, место, удаление. Применяются все или ни одна
  z.object({
    kind: z.literal('edit'),
    edits: z.array(taskEditSchema).min(1),
    // Правки по-человечески: задача и что с ней будет
    changes: z.array(z.string()),
    status: z.enum(CHAT_PROPOSAL_STATUSES),
  }),
  // Частичная правка config.json: объекты сливаются, остальное заменяется
  z.object({
    kind: z.literal('config'),
    patch: z.record(z.unknown()),
    // Изменённые поля по-человечески: путь и новое значение
    changes: z.array(z.string()),
    status: z.enum(CHAT_PROPOSAL_STATUSES),
  }),
  // Указание агенту цикла: в очередь указаний, как с вкладки «Ход»
  z.object({
    kind: z.literal('note'),
    scope: z.enum(NOTE_SCOPES),
    text: z.string().min(1),
    status: z.enum(CHAT_PROPOSAL_STATUSES),
  }),
]);
export type ChatProposal = z.infer<typeof chatProposalSchema>;

export const chatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  at: z.string(),
  // Агент и модель ответа: при лимите основного отвечает следующий в очереди
  agent: z.string().nullable().default(null),
  costUsd: z.number().nullable().default(null),
  proposals: z.array(chatProposalSchema).default([]),
  // Вложения человека: файлы в .autopilot/attachments, агент получает их пути
  attachments: z.array(z.string()).default([]),
  // Ответ оборван человеком или ошибкой
  error: z.string().nullable().default(null),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

// Прежний разговор из архива: по нему можно вернуться к обсуждению
export interface ChatArchiveEntry {
  id: string;
  // Первое сообщение человека — по нему разговор узнаётся
  title: string;
  messages: number;
  startedAt: string | null;
  lastAt: string | null;
  // Контекст сессии агента на последнем ответе; null — разговор старше учёта токенов
  contextTokens: number | null;
}

export interface ChatState {
  messages: ChatMessage[];
  // Контекст сессии агента на последнем ответе: столько он перечитывает на каждом сообщении
  contextTokens: number | null;
  // Агент сейчас отвечает
  busy: boolean;
  // Последнее действие агента во время ответа: инструмент и его аргумент
  activity: string | null;
  // Текст, который агент уже написал в этом ответе
  draft: string | null;
}
