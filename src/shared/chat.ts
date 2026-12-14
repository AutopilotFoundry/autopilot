import { z } from 'zod';

import { NOTE_SCOPES } from './loop';

// Обсуждение проекта с агентом: разговор о бэклоге, плане и настройках. Агент только читает; всё, что он хочет
// изменить, приходит предложением, и человек применяет его кнопкой

export const CHAT_PROPOSAL_STATUSES = ['pending', 'applied', 'dismissed'] as const;
export type ChatProposalStatus = (typeof CHAT_PROPOSAL_STATUSES)[number];

export const chatProposalSchema = z.discriminatedUnion('kind', [
  // Новый текст backlog.md целиком: порядок задач и есть план
  z.object({
    kind: z.literal('backlog'),
    content: z.string(),
    // Версия бэклога, на которую опирается предложение: если цикл или человек его с тех пор поменяли,
    // применить нельзя — иначе отметки цикла о сделанном потеряются
    baseMtimeMs: z.number().nullable().default(null),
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
