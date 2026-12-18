import { z } from 'zod';

import type { UpdateState } from './api';
import type { ChatState } from './chat';
import type { Locale } from './i18n';
import { t } from './i18n/instance';
import { MERGE_STATES, TASK_ORIGINS, TASK_STATUSES } from './tasks';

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
  'waiting-check',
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
  // Параллельная работа: слоты со своей задачей. При одном слоте список пуст. Очередь слияния — отдельным запросом
  // (loop.merges): она живёт и между запусками
  slots: SlotStatus[];
}

// Слот параллельной работы: копия репозиториев со своей итерацией, веткой и портами
export interface SlotStatus {
  slot: number;
  phase: LoopPhase;
  iteration: number | null;
  task: string | null;
  kind: IterationKind | null;
  itemId: string | null;
  branch: string | null;
  resumeAt: string | null;
  activeTool: ActiveTool | null;
  ports: SlotPortLease[];
  // Выключен человеком: доводит свою задачу и новой не берёт
  paused: boolean;
}

export interface SlotPortLease {
  name: string;
  env: string;
  port: number;
}

// Окружение слота (серверы проекта из его копии): поднимает цикл перед работой слота или человек кнопкой
export const SLOT_ENVIRONMENT_STATES = ['stopped', 'starting', 'running', 'stopping'] as const;
export type SlotEnvironmentState = (typeof SLOT_ENVIRONMENT_STATES)[number];
export const SLOT_ENVIRONMENT_ACTIONS = ['start', 'stop'] as const;
export type SlotEnvironmentAction = (typeof SLOT_ENVIRONMENT_ACTIONS)[number];

export interface SlotEnvironmentView {
  slot: number;
  state: SlotEnvironmentState;
  // Порты поднятого окружения; у погашенного пусто
  ports: SlotPortLease[];
  // Поднял человек: окружение живёт и после конца запуска, пока его не погасят
  held: boolean;
  // Копия слота есть на диске: без неё поднимать нечего, копию создаёт первый запуск
  copied: boolean;
  // Хвост вывода последней неудачной команды подъёма или остановки
  error: string | null;
}

// Шаг слияния ветки в основную: очередь → перебазирование → разрешение конфликта агентом → проверки → ожидание
// кнопки человека (ручное слияние) → перемотка ветки. failed — не слилась, ждёт решения человека
export const MERGE_STEPS = [
  'queued',
  'rebasing',
  'resolving',
  'verifying',
  'awaiting',
  'merging',
  'failed',
] as const;
export type MergeStep = (typeof MERGE_STEPS)[number];

export interface MergeEntryView {
  id: string;
  // Задача бэклога; null — работа без задачи (сверка документации, планирование с коммитами)
  itemId: string | null;
  title: string;
  branch: string;
  target: string;
  step: MergeStep;
  reason: string | null;
  // Коммитов в ветке относительно основной, по всем репозиториям
  commits: number;
  queuedAt: string;
}

// Решение человека по ветке в очереди: слить (ручное слияние или повтор после сбоя) или убрать из очереди
export const MERGE_ACTIONS = ['merge', 'retry', 'drop'] as const;
export type MergeAction = (typeof MERGE_ACTIONS)[number];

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
// merge — сессия агента, разрешающая конфликт или красную проверку при слиянии ветки в основную
export type IterationKind = 'task' | 'plan' | 'review' | 'spec' | 'acceptance' | 'docs' | 'merge';

// Над чем шла итерация: задача бэклога и подзадача (null — итерация над задачей целиком: требования, приёмка,
// техревью). Снимок на старте: история показывает задачу такой, какой она была, даже если её потом переименовали
export const iterationWorkSchema = z.object({
  itemId: z.string(),
  itemTitle: z.string(),
  subtask: z.object({ id: z.string(), title: z.string(), origin: z.enum(TASK_ORIGINS) }).nullable(),
  // Слот параллельной работы, где шла итерация; null — обычный цикл или очередь слияния
  slot: z.number().int().nullable().default(null),
  // Метки задачи на старте (solo, эксклюзивные, профили)
  tags: z.array(z.string()).default([]),
  // Задачи, после которых эта шла, с их состоянием на старте
  after: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        status: z.enum(TASK_STATUSES),
        merge: z.enum(MERGE_STATES).nullable(),
      }),
    )
    .default([]),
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
// Откуда пришёл стоп: журнал называет источник, чтобы стоп не выглядел беспричинным
export const STOP_SOURCES = ['window', 'tray', 'telegram', 'quit'] as const;
export type StopSource = (typeof STOP_SOURCES)[number];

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
  // Очередь слияния параллельной работы изменилась: ветка встала, прошла шаг, слилась или не слилась
  | { type: 'merges'; projectId: string }
  // Видео-конвейер: новый ассет, публикация встала в очередь, вышла или обновила статистику
  | { type: 'media'; projectId: string }
  // Окружение слота поднимается, поднялось, гасится или погасло
  | { type: 'environments'; projectId: string }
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
