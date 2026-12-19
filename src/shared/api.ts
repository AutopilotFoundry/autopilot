import type {
  AssistAnswer,
  AssistChoice,
  AssistEnvironmentAnswer,
  AssistField,
  AssistMode,
  AssistSetupAnswer,
  AssistTarget,
} from './assist';
import type { AutopilotLink, ShareTarget } from './brand';
import type { ChatArchiveEntry, ChatState } from './chat';
import type { ProjectKind } from './content';
import type { LanguageSetting, Locale } from './i18n';
import type { LibraryFileInfo, LibraryKind } from './library';
import type {
  AgentEvent,
  AgentNote,
  IterationOutcome,
  IterationRecord,
  LoopEvent,
  LoopFileKey,
  LoopLogLine,
  LoopStatus,
  MergeAction,
  MergeEntryView,
  NoteScope,
  SlotEnvironmentAction,
  SlotEnvironmentView,
  SteerMode,
  StopMode,
  StopSource,
} from './loop';
import type { AgentMediaRequest, MediaAssetView } from './media';
import type { Check, ProjectConfig, ReviewScopeKind } from './project-config';
import type { PublicationAction, PublicationView } from './publish';
import type { ProjectReport, ReportRange } from './report';
import type {
  AgentTaskRequest,
  BacklogItemRecord,
  HumanCheckAction,
  ItemHolder,
  TaskDraft,
  TaskPlace,
  TaskStatus,
} from './tasks';
import type { ThemeId } from './themes';
import type { WorkStyle } from './work-style';

export interface ProjectSummary {
  id: string;
  name: string;
  rootDir: string;
  status: LoopStatus;
  lastIteration: IterationRecord | null;
  openTasks: number;
  // Первая готовая задача бэклога: окно ведёт по ней в бэклог
  nextTask: { id: string; title: string } | null;
  configError: string | null;
}

export interface ProjectDetails extends ProjectSummary {
  config: ProjectConfig | null;
  loopDir: string;
}

export interface FolderInspection {
  path: string;
  exists: boolean;
  isGitRepo: boolean;
  hasLoopConfig: boolean;
  // Git репозитории в самой папке и на один уровень ниже
  repos: DetectedRepo[];
}

export interface DetectedRepo {
  name: string;
  path: string;
  hasPackageJson: boolean;
  scripts: string[];
  hasTsconfig: boolean;
  hasEslint: boolean;
  suggestedKind: 'app' | 'lib';
  suggestedChecks: Check[];
  suggestedRebuild: string | null;
}

export interface CreateProjectInput {
  rootDir: string;
  config: ProjectConfig;
  prompt: string;
  fixPrompt: string;
  backlog: string;
}

export interface StatsSummary {
  iterations: number;
  committed: number;
  rolledBack: number;
  empty: number;
  costUsd: number;
  commits: number;
}

// Ежедневная сводка вне приложения. Токен бота хранится отдельно, зашифрованным системой
export interface DigestSettings {
  enabled: boolean;
  time: string;
  withSummary: boolean;
  webhookUrl: string | null;
}

export type TelegramIterationEvents = 'all' | 'failures' | 'off';

// Управление из Telegram: привязанный чат, приём команд и какие события туда приходят
export interface TelegramSettings {
  chatId: string | null;
  control: boolean;
  events: { iterations: TelegramIterationEvents; stops: boolean; limits: boolean };
}

// Привязка чата: ссылка открывает бота с кодом, нажатие «Start» привязывает чат. Код живёт несколько минут
export interface TelegramLink {
  url: string;
  code: string;
  botName: string;
  expiresAt: string;
}

// Новая версия приложения: последний тег репозитория. latest null — ещё не проверяли или тегов нет
export interface UpdateState {
  current: string;
  latest: string | null;
  url: string | null;
  checkedAt: string | null;
  error: string | null;
}

export interface AppSettings {
  // Путь или имя в PATH для каждого встроенного агента; свой CLI указывается в проекте
  agentPaths: { claude: string; codex: string; opencode: string };
  notifyOnFailure: boolean;
  notifyOnStop: boolean;
  // В конце запуска — уведомление с короткой сводкой (без модели, бесплатно)
  notifyRunReport: boolean;
  keepRunningInTray: boolean;
  // autopilot — фирменная тёмная тема с огненным акцентом знака
  theme: ThemeId;
  // Выбор языка и язык, который из него вышел (system раскрывается по языкам системы)
  language: LanguageSetting;
  locale: Locale;
  digest: DigestSettings;
  // Задан ли токен Telegram бота; сам токен в окно не отдаётся
  telegramTokenSet: boolean;
  // Какие секреты провайдеров и площадок заданы (имена); сами секреты в окно не отдаются
  secretsSet: string[];
  miniWindow: { enabled: boolean; alwaysOnTop: boolean };
  telegram: TelegramSettings;
  // Библиотека своих CLI агентов, из которой их выбирают проекты
  customAgents: CustomAgentPreset[];
  // Раз в несколько часов проверять, не вышла ли новая версия
  checkUpdates: boolean;
  // Онбординг первого запуска пройден
  onboarded: boolean;
  // Закрытые подсказки первой настройки проекта
  dismissedHints: string[];
}

// Свой агент из библиотеки приложения: проект копирует его команду к себе, поэтому конфигурация проекта переносима
export interface CustomAgentPreset {
  id: string;
  name: string;
  command: string;
  // Как CLI сообщает о лимите подписки: регулярное выражение по выводу и коды выхода
  limitPattern: string;
  limitExitCodes: number[];
  args: string[];
}

export interface AgentAvailability {
  provider: 'claude' | 'codex' | 'opencode';
  version: string | null;
}

export interface EnvironmentInfo {
  agents: AgentAvailability[];
  // Версия каждого своего агента из библиотеки по id; null — команда не запускается
  customAgents: { id: string; version: string | null }[];
  gitVersion: string | null;
  shellPath: string;
  platform: AppPlatform | 'other';
}

export interface IterationPageQuery {
  projectId: string;
  limit: number;
  // Сколько самых новых пропустить: страница истории
  offset: number;
  outcome: IterationOutcome | null;
  query: string;
}

export type IterationCounts = Record<IterationOutcome, number> & { total: number };

// Все вызовы интерфейса к главному процессу: имя канала → аргумент и ответ
export interface ApiContract {
  'projects.list': { input: null; output: ProjectSummary[] };
  'projects.get': { input: { projectId: string }; output: ProjectDetails };
  'projects.inspectFolder': { input: { path: string }; output: FolderInspection };
  'projects.create': { input: CreateProjectInput; output: ProjectSummary };
  'projects.attach': { input: { rootDir: string }; output: ProjectSummary };
  'projects.updateConfig': {
    input: { projectId: string; config: ProjectConfig };
    output: ProjectDetails;
  };
  // purge: вместе с проектом в корзину уходит его папка .autopilot
  'projects.remove': { input: { projectId: string; purge: boolean }; output: null };
  // Новая папка проекта внутри выбранной: имя без разделителей, существующая папка не перезаписывается
  'projects.createFolder': { input: { parent: string; name: string }; output: { path: string } };
  'projects.initRepo': { input: { path: string }; output: null };
  'projects.defaultPrompts': {
    input: { kind: ProjectKind };
    output: { prompt: string; fixPrompt: string; backlog: string };
  };
  'loop.start': { input: { projectId: string; allowDirty: boolean }; output: LoopStatus };
  'loop.stop': {
    input: { projectId: string; mode: StopMode; source?: StopSource };
    output: LoopStatus;
  };
  'loop.cancelStop': { input: { projectId: string }; output: LoopStatus };
  'loop.skipPause': { input: { projectId: string }; output: LoopStatus };
  'loop.planOnce': { input: { projectId: string; allowDirty: boolean }; output: LoopStatus };
  // Независимое ревью: в идущем цикле — перед следующей итерацией, в стоящем — разовым запуском
  'loop.reviewOnce': {
    input: { projectId: string; allowDirty: boolean; scope: ReviewScopeKind };
    output: LoopStatus;
  };
  // slot — слот параллельной работы; без него — единственный идущий
  'loop.abortIteration': { input: { projectId: string; slot?: number }; output: LoopStatus };
  // Выключить слот после его задачи (paused) или включить снова
  'loop.slotPause': {
    input: { projectId: string; slot: number; paused: boolean };
    output: LoopStatus;
  };
  // Окружения слотов параллельной работы и кнопка человека: поднять или погасить окружение копии слота
  'loop.environments': { input: { projectId: string }; output: SlotEnvironmentView[] };
  'loop.environmentAction': {
    input: { projectId: string; slot: number; action: SlotEnvironmentAction };
    output: SlotEnvironmentView[];
  };
  // Очередь слияния параллельной работы и решение человека по ветке в ней
  'loop.merges': { input: { projectId: string }; output: MergeEntryView[] };
  'loop.mergeAction': {
    input: { projectId: string; itemId: string; action: MergeAction };
    output: LoopStatus;
  };
  // Удалить копии репозиториев параллельной работы; ответ — сколько удалено
  'loop.removeWorktrees': { input: { projectId: string }; output: number };
  // Поправить агента на ходу: у агента с живым вводом — сообщением в ту же сессию, у остальных сессия
  // останавливается и продолжается с указанием человека
  'loop.steer': {
    input: {
      projectId: string;
      text: string;
      mode: SteerMode;
      attachments?: string[];
      slot?: number;
    };
    output: LoopStatus;
  };
  // Решить за проверяющего: засчитать идущее техревью или приёмку либо вернуть задачу с замечанием
  'loop.decideCheck': {
    input: { projectId: string; pass: boolean; text: string; slot?: number };
    output: LoopStatus;
  };
  // Вложение человека в .autopilot/attachments: данные base64, ответ — имя файла и ссылка от корня проекта
  'attachments.save': {
    input: { projectId: string; name: string; data: string };
    output: { file: string; ref: string };
  };
  'attachments.read': { input: { projectId: string; file: string }; output: { dataUrl: string } };
  'backlog.open': { input: { projectId: string }; output: BacklogItemRecord[] };
  // Одна задача с подзадачами, в любом статусе: «Ход» показывает задачу итерации. null — задачу удалили
  'backlog.get': { input: { itemId: string }; output: BacklogItemRecord | null };
  'backlog.history': {
    // query — поиск по названию, описанию, заметке, меткам и подзадачам
    input: {
      projectId: string;
      status: 'done' | 'blocked';
      limit: number;
      offset: number;
      query?: string;
    };
    output: { items: BacklogItemRecord[]; total: number };
  };
  'backlog.search': { input: { projectId: string; query: string }; output: string };
  'backlog.add': {
    input: { projectId: string; tasks: TaskDraft[]; place: TaskPlace };
    output: BacklogItemRecord[];
  };
  // Задачи текстом markdown («- [ ] Название», тело с отступом): вставка списком, предложения обсуждения
  'backlog.import': {
    input: { projectId: string; markdown: string; place: TaskPlace };
    output: number;
  };
  'backlog.update': {
    input: { itemId: string; title?: string; body?: string; tags?: string[] };
    output: BacklogItemRecord;
  };
  'backlog.remove': { input: { itemId: string }; output: null };
  'backlog.move': { input: { itemId: string; index: number }; output: null };
  // Порядок задачи: после каких задач её брать
  'backlog.setAfter': { input: { itemId: string; after: string[] }; output: null };
  // Что держит ждущие задачи: названия незаконченных предшественниц по id задачи
  'backlog.holders': { input: { projectId: string }; output: Record<string, ItemHolder[]> };
  // Сделанные задачи, которые ждут проверки человеком
  'backlog.awaitingCheck': { input: { projectId: string }; output: BacklogItemRecord[] };
  // Решение по проверке: принять или вернуть с замечанием (оно станет подзадачей)
  'backlog.resolveCheck': {
    input: { projectId: string; itemId: string; action: HumanCheckAction; comment: string };
    output: null;
  };
  'backlog.reopen': { input: { itemId: string }; output: null };
  'backlog.block': { input: { itemId: string; reason: string }; output: null };
  // Человек отмечает задачу сделанной: открытые подзадачи закрываются вместе с ней
  'backlog.close': { input: { itemId: string }; output: null };
  'backlog.resetSpec': { input: { itemId: string }; output: null };
  'backlog.addSubtasks': { input: { itemId: string; tasks: TaskDraft[] }; output: null };
  'backlog.updateSubtask': {
    input: { subtaskId: string; title?: string; body?: string; tags?: string[] };
    output: null;
  };
  'backlog.subtaskStatus': {
    input: { subtaskId: string; status: TaskStatus };
    output: null;
  };
  'backlog.removeSubtask': { input: { subtaskId: string }; output: null };
  // Переделать подзадачу: открывается она и, если задача закрыта, задача — в конец бэклога
  'backlog.redoSubtask': { input: { subtaskId: string }; output: null };
  // Переоткрыть задачу целиком: она и все подзадачи открыты заново, возвраты приёмки обнулены
  'backlog.restart': { input: { itemId: string }; output: null };
  // Команда агента `autopilot task …` из сессии цикла: ответ — текст для агента
  'agent.task': { input: AgentTaskRequest; output: string };
  'agent.media': { input: AgentMediaRequest; output: string };
  'media.assets': { input: { projectId: string }; output: MediaAssetView[] };
  // Библиотека видео-проекта: файл приходит base64, ответ — путь внутри библиотеки (<вид>/<имя>)
  'library.save': {
    input: { projectId: string; kind: LibraryKind; name: string; data: string };
    output: { file: string };
  };
  'library.remove': { input: { projectId: string; file: string }; output: null };
  'library.preview': {
    input: { projectId: string; file: string };
    output: { dataUrl: string | null };
  };
  'library.files': { input: { projectId: string }; output: LibraryFileInfo[] };
  'publish.list': { input: { projectId: string }; output: PublicationView[] };
  'publish.open': { input: { projectId: string; id: string }; output: null };
  'publish.action': {
    input: { projectId: string; id: string; action: PublicationAction };
    output: null;
  };
  'notes.list': { input: { projectId: string }; output: AgentNote[] };
  'notes.add': {
    input: { projectId: string; text: string; scope: NoteScope; attachments?: string[] };
    output: AgentNote[];
  };
  'notes.remove': { input: { projectId: string; noteId: string }; output: AgentNote[] };
  'loop.log': { input: { projectId: string; limit: number }; output: LoopLogLine[] };
  'loop.workingTree': { input: { projectId: string }; output: RepoTreeState[] };
  'loop.discardDirty': { input: { projectId: string }; output: RepoTreeState[] };
  'iterations.list': {
    input: { projectId: string; limit: number; before: number | null };
    output: IterationRecord[];
  };
  // Страница истории с фильтром по итогу и поиском по задаче, коммитам и номеру — по всей истории, а не по загруженному
  'iterations.page': {
    input: IterationPageQuery;
    output: { items: IterationRecord[]; total: number };
  };
  // Число итераций по итогам: счётчики фильтров истории
  'iterations.counts': { input: { projectId: string }; output: IterationCounts };
  'iterations.events': { input: { iterationId: string }; output: AgentEvent[] };
  'iterations.stats': {
    input: { projectId: string; sinceHours: number | null };
    output: StatsSummary;
  };
  'files.read': {
    input: { projectId: string; key: LoopFileKey };
    output: { content: string; mtimeMs: number | null };
  };
  'files.write': {
    input: { projectId: string; key: LoopFileKey; content: string; baseMtimeMs: number | null };
    output: { mtimeMs: number };
  };
  'reports.build': { input: { projectId: string; range: ReportRange }; output: ProjectReport };
  'reports.summarize': { input: { projectId: string; range: ReportRange }; output: ProjectReport };
  'reports.markSeen': { input: { projectId: string; to: string }; output: null };
  'iterations.diff': { input: { iterationId: string }; output: IterationDiff[] };
  'iterations.patch': {
    input: { iterationId: string; sha: string };
    output: { patch: string; truncated: boolean };
  };
  'iterations.review': {
    input: {
      iterationId: string;
      decision: 'accepted' | 'changes' | 'reverted' | 'resume-failed';
      comment: string | null;
    };
    output: { record: IterationRecord; note: string };
  };
  // Подсказки ИИ: черновик поля или быстрая настройка нового проекта; requestId — чтобы остановить
  'assist.field': {
    input: {
      requestId: string;
      target: AssistTarget;
      field: AssistField;
      current: string;
      wish: string;
      choice: AssistChoice;
    };
    output: AssistAnswer;
  };
  'assist.setup': {
    input: {
      requestId: string;
      target: AssistTarget;
      wish: string;
      choice: AssistChoice;
      mode: AssistMode;
      style: WorkStyle;
    };
    output: AssistSetupAnswer;
  };
  'assist.environment': {
    input: { requestId: string; target: AssistTarget; wish: string; choice: AssistChoice };
    output: AssistEnvironmentAnswer;
  };
  'assist.cancel': { input: { requestId: string }; output: null };
  // Обсуждение проекта с агентом
  'chat.state': { input: { projectId: string }; output: ChatState };
  'chat.send': {
    input: { projectId: string; text: string; attachments: string[] };
    output: ChatState;
  };
  'chat.stop': { input: { projectId: string }; output: null };
  'chat.reset': { input: { projectId: string }; output: ChatState };
  'chat.archives': { input: { projectId: string }; output: ChatArchiveEntry[] };
  'chat.restore': { input: { projectId: string; archiveId: string }; output: ChatState };
  'chat.resolve': {
    input: { projectId: string; messageId: string; index: number; action: 'apply' | 'dismiss' };
    output: ChatState;
  };
  'files.stats': { input: { projectId: string }; output: PromptStats };
  'files.compact': {
    input: { projectId: string; key: 'decisions' | 'analysis' };
    output: { before: number; after: number; archive: string };
  };
  'analytics.project': { input: { projectId: string; days: number }; output: ProjectAnalytics };
  'app.setTelegramToken': { input: { token: string | null }; output: AppSettings };
  'app.setSecret': { input: { name: string; value: string | null }; output: AppSettings };
  'app.sendDigestNow': { input: null; output: { sent: number } };
  'app.telegramLink': { input: null; output: TelegramLink };
  'app.telegramUnlink': { input: null; output: AppSettings };
  'app.toggleMini': { input: null; output: null };
  'app.openDataFolder': { input: null; output: null };
  'app.settings': { input: null; output: AppSettings };
  'app.updateSettings': { input: AppSettings; output: AppSettings };
  'app.environment': { input: null; output: EnvironmentInfo };
  // Запускается ли команда своего агента: версия или null
  'app.probeAgent': { input: { command: string }; output: { version: string | null } };
  // Модели, которые видит OpenCode с подключёнными провайдерами: подсказки в полях моделей
  'app.opencodeModels': { input: null; output: { models: string[] } };
  // Видит ли Claude Code расширение Claude in Chrome из фоновой сессии, как в цикле
  'app.checkBrowser': { input: null; output: { connected: boolean; detail: string } };
  'app.update': { input: null; output: UpdateState };
  'app.checkUpdate': { input: null; output: UpdateState };
  // Открыть страницу релиза новой версии в браузере
  'app.openRelease': { input: null; output: null };
  // Открыть страницу проекта Autopilot в браузере: репозиторий, как предложить правку, сообщить об ошибке
  'app.openLink': { input: { link: AutopilotLink }; output: null };
  // Окно публикации соцсети с текстом поста и ссылкой на Autopilot; адрес собирает главный процесс
  'app.share': { input: { target: ShareTarget; text: string }; output: null };
  'app.pickFolder': { input: { title: string }; output: string | null };
  // Сохранить картинку из окна (карточка «Поделиться») через системный диалог; null — человек отменил
  'app.saveImage': { input: { name: string; png: string }; output: string | null };
  'app.openPath': { input: { path: string }; output: null };
}

// Изменения итерации по репозиториям: статистика git, без самого текста правок — он открывается в git
export interface IterationDiff {
  repo: string;
  sha: string;
  subject: string;
  files: { path: string; added: number; removed: number }[];
}

// Размер того, что агент читает каждую итерацию: промпт и файлы памяти цикла, в примерных токенах
export interface PromptStats {
  promptTokens: number;
  files: { key: string; chars: number; tokens: number; heavy: boolean }[];
}

export interface WeekStats {
  week: string;
  iterations: number;
  committed: number;
  rolledBack: number;
  costUsd: number;
}

export interface ProjectAnalytics {
  days: number;
  weeks: WeekStats[];
  costPerDoneTask: number | null;
  medianIterationMs: number | null;
  rollbackRate: number;
  failingChecks: { check: string; count: number }[];
  repos: { repo: string; commits: number }[];
  expensive: { number: number; task: string | null; costUsd: number }[];
  unreviewed: number;
}

export interface RepoTreeState {
  repo: string;
  branch: string | null;
  dirty: string[];
}

export type ApiChannel = keyof ApiContract;
export type ApiInput<C extends ApiChannel> = ApiContract[C]['input'];
export type ApiOutput<C extends ApiChannel> = ApiContract[C]['output'];

// Ошибка, которую главный процесс отдаёт интерфейсу как есть: текст рассчитан на человека
export interface ApiErrorPayload {
  code: string;
  message: string;
}

export type ApiResult<T> = { ok: true; value: T } | { ok: false; error: ApiErrorPayload };

export type AppPlatform = 'darwin' | 'win32' | 'linux';

export interface RendererBridge {
  // Платформа нужна окну для раскладки (кнопки окна macOS) и модификатора горячих клавиш
  platform: AppPlatform;
  // Язык интерфейса на момент открытия окна; дальше он приходит событием locale
  locale: Locale;
  invoke<C extends ApiChannel>(channel: C, input: ApiInput<C>): Promise<ApiResult<ApiOutput<C>>>;
  subscribe(listener: (event: LoopEvent) => void): () => void;
}
