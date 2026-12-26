import type { AgentEvent, ModelUsage } from '@shared/loop';
import type { AgentSetup, ProjectConfig, SessionSubagent } from '@shared/project-config';

export interface AgentSessionRequest {
  cwd: string;
  prompt: string;
  model: string;
  effort: string;
  // Браузер задачам, которым он нужен: Claude — Chrome человека, Codex — Playwright MCP
  chrome: boolean;
  // Подпись агента соавтором в коммитах (Claude добавляет её сам, если не запретить)
  coAuthor: boolean;
  // Субагенты проекта с моделями этого агента; агент без них получает роли в промпте
  subagents: SessionSubagent[];
  // Защищённые пути абсолютными шаблонами: агент с запретами инструментов (Claude) получает их заранее,
  // остальных проверяет сторож после сессии
  deniedPaths: { glob: string; read: boolean }[];
  // Запрещённые команды правилами Claude (Bash(git push:*)); остальных агентов обрывает сторож событий
  deniedCommands: string[];
  addDirs: string[];
  // Сессия только читает (обсуждение проекта): Claude без инструментов правки, Codex в песочнице read-only,
  // OpenCode встроенным агентом plan
  readOnly: boolean;
  env: Record<string, string>;
  // Папка с командой autopilot для агента в начало PATH; null — сессии бэклог не нужен
  pathPrefix: string | null;
  extraArgs: string[];
  // Потолок расхода одной сессии; его соблюдает Claude Code, другие агенты лимит не поддерживают
  maxBudgetUsd: number | null;
  // Продолжить прерванную сессию агента с её контекстом; null — новая сессия
  resumeSessionId: string | null;
  // Сообщения человека в идущую сессию; агент без живого ввода её не подключает, и поправка перезапускает сессию
  inbox?: SessionInbox;
  logPath: string;
  timeoutMs: number;
  signal: AbortSignal;
  onEvent: (event: AgentEvent) => void;
  onSpawn: (pid: number) => void;
}

// Ввод идущей сессии для сообщений человека. Агент с живым вводом (Claude) подключает его, пока работает: сообщение
// доходит посреди работы в ту же сессию. connect(null) — сессия больше не принимает сообщения
export interface SessionInbox {
  connect(send: ((text: string) => void) | null): void;
}

export interface AgentSessionResult {
  exitCode: number | null;
  timedOut: boolean;
  aborted: boolean;
  // Агент прислал итог, но процесс не вышел и был остановлен
  hungOnExit: boolean;
  // Сессия, которую можно продолжить (--resume у Claude); null — агент продолжение не поддерживает
  sessionId: string | null;
  // Итоговый ответ агента целиком: события журнала обрезаются, а чату и предложениям нужен весь текст
  answer: string | null;
  // Хвост всего вывода сессии: по нему лимит ищется только у агентов без структурного потока
  transcript: string;
  // Лимит подписки событием потока агента — самый надёжный признак
  limit: AgentLimitSignal | null;
  // Тексты ошибок сессии (итог с ошибкой, события error, stderr, строки вне JSON потока)
  errorText: string;
  // Расход сообщает не каждый агент
  costUsd: number | null;
  turns: number | null;
  // Токены сессии по моделям; null — агент их не сообщает
  tokens: SessionTokens | null;
}

export interface SessionTokens {
  models: ModelUsage[];
  peakContext: number | null;
  contextWindow: number | null;
  requests: number;
}

export interface AgentLimitSignal {
  // Текст для журнала: сообщение агента или вид лимита
  text: string;
  resetsAt: Date | null;
}

// Один агент: сессия над задачей, короткий запрос для проверки лимита, версия CLI
export interface AgentRunnerPort {
  readonly label: string;
  // Умеет ли CLI своих субагентов (Claude Code — флагом --agents)
  readonly nativeSubagents: boolean;
  // Агент получает браузер на задачу с браузером; свой агент (custom) — нет
  readonly browser: boolean;
  run(request: AgentSessionRequest): Promise<AgentSessionResult>;
  probe(model: string, cwd: string, env?: Record<string, string>): Promise<string>;
  // Короткий ответ на вопрос без инструментов и без доступа к файлам: пересказ отчёта
  complete(request: CompletionRequest): Promise<CompletionResult>;
  version(): Promise<string | null>;
}

export interface CompletionRequest {
  prompt: string;
  model: string;
  effort: string;
  cwd: string;
  // Долгие ответы (сжатие большого файла памяти) получают свой срок и потолок расхода
  timeoutMs: number;
  maxBudgetUsd: number;
  // Картинки, которые модель смотрит (кадры ролика): абсолютные пути; агент без зрения их не получает
  images?: string[];
  // Окружение проекта и аккаунта, под которым идёт запрос
  env?: Record<string, string>;
}

// Срок и потолок короткого ответа по умолчанию: пересказ и проверка бэклога стоят центы
export const COMPLETION_TIMEOUT_MS = 180_000;
export const COMPLETION_BUDGET_USD = 0.25;

export interface CompletionResult {
  text: string;
  costUsd: number | null;
}

// Выбор агента по конфигурации проекта: основного или запасного
export interface AgentRegistryPort {
  runnerFor(agent: Pick<AgentSetup, 'provider' | 'custom'>): AgentRunnerPort;
  // Имя исполняемого файла агента проекта: осиротевший процесс добивается, только если его команда с ним совпадает
  binaryName(agent: ProjectConfig['agent']): string;
}
