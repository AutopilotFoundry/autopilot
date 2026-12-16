import { z } from 'zod';

import type { UpdateState } from './api';
import type { ChatState } from './chat';
import type { Locale } from './i18n';
import { t } from './i18n/instance';
import { TASK_ORIGINS } from './tasks';

// Состояние цикла одного проекта, как его видит интерфейс
export const LOOP_PHASES = [
  'stopped',
  'starting',
  'working',
  'verifying',
  'fixing',
  'rolling-back',
  'idle-pause',
  'fail-pause',
  'waiting-limit',
  'waiting-schedule',
  'waiting-power',
  'stopping',
] as const;
export type LoopPhase = (typeof LOOP_PHASES)[number];

export interface LoopStatus {
  projectId: string;
  phase: LoopPhase;
  // Мягкий стоп запрошен: текущая итерация доработает и цикл выйдет
  stopRequested: boolean;
  iteration: number | null;
  task: string | null;
  // Вид текущей итерации: задача, требования ПМ, приёмка, ревью, планирование, документация
  kind: IterationKind | null;
  branch: string | null;
  consecutiveFails: number;
  // Когда закончится пауза или ожидание лимита
  resumeAt: string | null;
  startedAt: string | null;
  message: string | null;
  // Что агент выполняет сейчас: последний начатый и ещё не завершённый вызов инструмента
  activeTool: ActiveTool | null;
}

export interface ActiveTool {
  tool: string;
  text: string;
  since: string;
}

// Указания человека агенту: разовое следующей итерации, постоянное до отмены, только при планировании
export const NOTE_SCOPES = ['next', 'always', 'plan'] as const;
export type NoteScope = (typeof NOTE_SCOPES)[number];
export const noteScopeSchema = z.enum(NOTE_SCOPES);

// Длина указания агенту: одна граница для ввода, чата и чтения notes.json, иначе длинное указание пропадало при чтении
export const MAX_NOTE_TEXT = 20_000;

export const agentNoteSchema = z.object({
  id: z.string().min(1),
  text: z.string().trim().min(1).max(MAX_NOTE_TEXT),
  scope: noteScopeSchema,
  createdAt: z.string(),
  // Файлы из .autopilot/attachments: картинки и документы к указанию
  attachments: z.array(z.string()).default([]),
});

// Имя сохранённого вложения: «<id>-<имя>», только безопасные символы, без путей
export const ATTACHMENT_FILE = /^[a-z0-9]{8}-[\w.\-а-яё]{1,120}$/i;
export const attachmentFileSchema = z.string().regex(ATTACHMENT_FILE);
// Папка цикла в корне проекта
export const LOOP_DIR_NAME = '.autopilot';
export const ATTACHMENTS_DIR = 'attachments';

// Ссылка на вложение в тексте (бэклог, указание) — от корня проекта
export function attachmentRef(file: string): string {
  return `${LOOP_DIR_NAME}/${ATTACHMENTS_DIR}/${file}`;
}
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'];

// Вложения в тексте для агента: абсолютные пути и как их открыть
export function attachmentsText(paths: string[]): string {
  if (paths.length === 0) return '';
  return t('agent:attachments', { list: paths.map(path => `- ${path}`).join('\n') });
}

export function isImageFile(file: string): boolean {
  return IMAGE_EXTENSIONS.includes(file.split('.').pop()?.toLowerCase() ?? '');
}
export type AgentNote = z.infer<typeof agentNoteSchema>;

export const ITERATION_OUTCOMES = [
  'running',
  'committed',
  'backlog-updated',
  'empty',
  'rolled-back',
  'interrupted',
] as const;
export type IterationOutcome = (typeof ITERATION_OUTCOMES)[number];
// Итог законченной итерации
export type FinishedOutcome = Exclude<IterationOutcome, 'running'>;

// spec — требования продакт-менеджера к возможности до работы; acceptance — его решение по сданной возможности;
// docs — сверка документации проекта с кодом, своя итерация раз в несколько задач
export type IterationKind = 'task' | 'plan' | 'review' | 'spec' | 'acceptance' | 'docs';

// Над чем шла итерация: задача бэклога и подзадача (null — итерация над задачей целиком: требования, приёмка,
// техревью). Снимок на старте: история показывает задачу такой, какой она была, даже если её потом переименовали
export const iterationWorkSchema = z.object({
  itemId: z.string(),
  itemTitle: z.string(),
  subtask: z.object({ id: z.string(), title: z.string(), origin: z.enum(TASK_ORIGINS) }).nullable(),
});
export type IterationWork = z.infer<typeof iterationWorkSchema>;

export interface IterationCommit {
  repo: string;
  sha: string;
  subject: string;
}

// Ревью человека не держит цикл: решение превращается в отметку или в задачу агенту
export const REVIEW_DECISIONS = ['accepted', 'changes', 'reverted'] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export interface IterationReview {
  decision: ReviewDecision;
  comment: string | null;
  at: string;
}

// Расход токенов одной модели: у Claude в итерации бывает несколько (основная, субагенты, быстрая модель CLI)
export const modelUsageSchema = z.object({
  model: z.string(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  cacheReadTokens: z.number(),
  cacheWriteTokens: z.number(),
  // null — агент не сообщил стоимость по модели
  costUsd: z.number().nullable(),
});
export type ModelUsage = z.infer<typeof modelUsageSchema>;

// Расход итерации по всем её сессиям (задача, починки, поправки): модели суммируются, пик контекста — наибольший
export const iterationUsageSchema = z.object({
  models: z.array(modelUsageSchema),
  // Наибольший контекст одного запроса: вход, прочитанное и записанное в кэш. null — агент не сообщает
  peakContext: z.number().nullable(),
  // Окно контекста основной модели, если агент его сообщает
  contextWindow: z.number().nullable(),
  requests: z.number(),
  sessions: z.number(),
});
export type IterationUsage = z.infer<typeof iterationUsageSchema>;

export interface IterationRecord {
  id: string;
  projectId: string;
  number: number;
  kind: IterationKind;
  task: string | null;
  work: IterationWork | null;
  model: string;
  effort: string;
  branch: string | null;
  startedAt: string;
  finishedAt: string | null;
  outcome: IterationOutcome;
  fixAttempts: number;
  commits: IterationCommit[];
  reason: string | null;
  failedBranch: string | null;
  costUsd: number | null;
  turns: number | null;
  usage: IterationUsage | null;
  review: IterationReview | null;
  // Агент, который на деле работал (запасной при лимите основного)
  agent: string | null;
}

// Разобранная строка потока stream-json агента
export type AgentEventKind =
  'text' | 'tool' | 'tool-result' | 'system' | 'result' | 'stderr' | 'loop';

// Событие для журнала и показа: длинный текст обрезается. Логика (запреты команд, ответ чата) видит событие целиком
export const MAX_AGENT_EVENT_TEXT = 4000;

export function clipAgentEvent<T extends { text: string }>(event: T): T {
  return event.text.length > MAX_AGENT_EVENT_TEXT
    ? { ...event, text: `${event.text.slice(0, MAX_AGENT_EVENT_TEXT)}…` }
    : event;
}

export interface AgentEvent {
  seq: number;
  at: string;
  kind: AgentEventKind;
  text: string;
  tool: string | null;
  isError: boolean;
}

// Файлы цикла в папке .autopilot. Бэклог с историей сделанного и заблокированного — в базе приложения
export const LOOP_FILE_KEYS = ['prompt', 'fixPrompt', 'decisions', 'analysis', 'failures'] as const;
export type LoopFileKey = (typeof LOOP_FILE_KEYS)[number];
export const loopFileKeySchema = z.enum(LOOP_FILE_KEYS);

// soft — после итерации; now — сразу, правки остаются; revert — сразу, правки итерации откатываются
// Поправка агента на ходу: продолжить с правками итерации или откатить их и начать задачу заново
export const STEER_MODES = ['continue', 'revert'] as const;
export type SteerMode = (typeof STEER_MODES)[number];

export const STOP_MODES = ['soft', 'now', 'revert'] as const;
export type StopMode = (typeof STOP_MODES)[number];

export type LoopEvent =
  | { type: 'status'; status: LoopStatus }
  | { type: 'iteration'; iteration: IterationRecord }
  | { type: 'agent'; projectId: string; iterationId: string; event: AgentEvent }
  | { type: 'log'; projectId: string; line: LoopLogLine }
  | { type: 'notes'; projectId: string }
  // Бэклог проекта изменился: человек, агент, продакт-менеджер или приёмка
  | { type: 'backlog'; projectId: string }
  | { type: 'files'; projectId: string; keys: LoopFileKey[] }
  // Человек сохранил конфигурацию проекта
  | { type: 'config'; projectId: string }
  // Агент упёрся в лимит подписки: next — запасной, который продолжает работу, null — очередь исчерпана
  | { type: 'limit'; projectId: string; agent: string; limit: string; next: string | null }
  // Обсуждение проекта изменилось: новое сообщение, ход ответа агента, применённое предложение
  | { type: 'chat'; projectId: string; state: ChatState }
  // Проверка обновлений приложения
  | { type: 'update'; state: UpdateState }
  // Человек сменил язык интерфейса: окно переключает переводы и перечитывает тексты главного процесса
  | { type: 'locale'; locale: Locale }
  // Трей или CLI просят окно открыть проект
  | { type: 'navigate'; projectId: string };

export interface LoopLogLine {
  at: string;
  level: 'info' | 'warn' | 'error';
  text: string;
}
