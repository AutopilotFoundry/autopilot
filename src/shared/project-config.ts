import { z } from 'zod';

import { contentSchema, projectKindSchema } from './content';
import { t } from './i18n/instance';
import { v } from './i18n/validation';

// Конфигурация проекта лежит в <корень>/.autopilot/config.json; папку цикла приложение скрывает от git проекта

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const effortSchema = z.enum(EFFORTS);
export type Effort = z.infer<typeof effortSchema>;

export const modelProfileSchema = z.object({
  model: z.string().trim().min(1),
  effort: effortSchema,
});
export type ModelProfile = z.infer<typeof modelProfileSchema>;

export const MODEL_PROFILE_KEYS = ['task', 'simple', 'hard', 'plan', 'fix', 'summary'] as const;
export type ModelProfileKey = (typeof MODEL_PROFILE_KEYS)[number];

export const checkSchema = z.discriminatedUnion('kind', [
  // Команда должна завершиться с кодом 0
  z.object({ kind: z.literal('command'), name: z.string().min(1), command: z.string().min(1) }),
  // Число совпадений шаблона в выводе команды не растёт: планка долга опускается вместе с ним
  z.object({
    kind: z.literal('ratchet'),
    name: z.string().min(1),
    command: z.string().min(1),
    countPattern: z.string().min(1),
  }),
  // Пока полная команда красная, проверяются только изменённые итерацией файлы; став зелёной, она проверяется целиком
  z.object({
    kind: z.literal('progressive'),
    name: z.string().min(1),
    fullCommand: z.string().min(1),
    changedCommand: z.string().min(1),
    globs: z.array(z.string().min(1)).min(1),
  }),
  // Видео-проект: изменённые эпизоды рендерятся ({slug} в команде и пути), ролик проверяется по формату и длине,
  // а его кадры — оценщиком по критериям качества
  z.object({
    kind: z.literal('video'),
    name: z.string().min(1),
    render: z.string().min(1),
    output: z.string().min(1),
  }),
]);
export type Check = z.infer<typeof checkSchema>;
export type CheckKind = Check['kind'];

export const repoConfigSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .regex(/^[\w.-]+$/, v('fileName')),
  // Путь относительно корня проекта; "." — сам корень
  path: z.string().trim().min(1),
  // Библиотеки проверяются первыми и пересобираются после отката: потребители видят их сборку
  kind: z.enum(['app', 'lib']),
  checks: z.array(checkSchema),
  rebuildCommand: z.string().trim().optional(),
});
export type RepoConfig = z.infer<typeof repoConfigSchema>;

// Модель метки у одного агента очереди: точечно поверх профиля. Агент узнаётся по ключу agentKey
export const tagModelSchema = z.object({
  agent: z.string().trim().min(1),
  model: z.string().trim().min(1),
  effort: effortSchema,
});
export type TagModel = z.infer<typeof tagModelSchema>;

// Субагент: помощник, которому агент поручает часть задачи (ревью, тесты, поиск). Описание решает, когда его звать.
// Модель задаётся отдельно для каждого агента очереди; без записи субагент работает моделью сессии
export const subagentSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9-]{1,40}$/, v('subagentName')),
  description: z.string().trim().min(1, v('subagentDescription')).max(500),
  prompt: z.string().trim().min(1, v('subagentPrompt')),
  // Инструменты субагента (Read, Grep, Bash…); пусто — все инструменты агента
  tools: z.array(z.string().trim().min(1)).default([]),
  models: z
    .array(z.object({ agent: z.string().trim().min(1), model: z.string().trim().min(1) }))
    .default([]),
});
export type Subagent = z.infer<typeof subagentSchema>;

// Субагент для одного агента очереди: модель уже выбрана; null — модель сессии
export interface SessionSubagent {
  name: string;
  description: string;
  prompt: string;
  tools: string[];
  model: string | null;
}

export function sessionSubagents(
  agent: Pick<AgentSetup, 'provider' | 'custom'>,
  subagents: Subagent[],
): SessionSubagent[] {
  const key = agentKey(agent);
  return subagents.map(subagent => ({
    name: subagent.name,
    description: subagent.description,
    prompt: subagent.prompt,
    tools: subagent.tools,
    model: subagent.models.find(item => item.agent === key)?.model ?? null,
  }));
}

export const tagRuleSchema = z.object({
  tag: z
    .string()
    .trim()
    .min(1)
    .regex(/^[\w-]+$/),
  // Профиль, модель которого берёт каждый агент очереди
  profile: z.enum(MODEL_PROFILE_KEYS).optional(),
  // Свои модели метки у отдельных агентов; агент без записи берёт модель профиля
  models: z.array(tagModelSchema).default([]),
  // Задача с этой меткой получает браузер (--chrome) и MCP серверы
  chrome: z.boolean().default(false),
});
export type TagRule = z.infer<typeof tagRuleSchema>;

// Виды задач, которые агент заводит сам. Фокус проекта ограничивает их: выключенный вид агент не заводит
export const TASK_FOCUS_KINDS = ['features', 'polish', 'hardening', 'performance'] as const;
export type TaskFocusKind = (typeof TASK_FOCUS_KINDS)[number];
export function focusLabel(kind: TaskFocusKind): string {
  return t(`config:focus.${kind}.label`);
}

// Вид задач словами для промпта агента
export function focusPrompt(kind: TaskFocusKind): string {
  return t(`config:focus.${kind}.prompt`);
}

// Как цикл ведёт работу. delivery: iterative — задача за задачей как есть; complete — возможность доводится
// до конца во всех слоях из layers, прежде чем браться за следующую
export const DELIVERY_MODES = ['iterative', 'complete'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];
export const CONTENT_SCOPES = ['none', 'sample', 'full'] as const;
export type ContentScope = (typeof CONTENT_SCOPES)[number];
export function contentScopeLabel(scope: ContentScope): string {
  return t(`config:content.${scope}.label`);
}

export function contentScopePrompt(scope: ContentScope): string {
  return t(`config:content.${scope}.prompt`);
}
// Значения по умолчанию с текстом создаются на языке интерфейса в момент вызова: они становятся данными
// проекта, поэтому новый проект получает их на том языке, на котором его заводят
export function defaultDeliveryLayers(): string[] {
  return [
    t('config:defaults.layers.server'),
    t('config:defaults.layers.contracts'),
    t('config:defaults.layers.ui'),
    t('config:defaults.layers.content'),
    t('config:defaults.layers.check'),
  ];
}
export function defaultAcceptanceAspects(): string[] {
  return [
    t('config:defaults.aspects.ui'),
    t('config:defaults.aspects.states'),
    t('config:defaults.aspects.logic'),
    t('config:defaults.aspects.reliability'),
    t('config:defaults.aspects.performance'),
  ];
}
// Порог находок ревью: critical — только критичное, minor — всё. Общий для ревью кода и техревью задачи
export const REVIEW_SEVERITIES = ['critical', 'major', 'minor'] as const;
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number];

// Что продакт-менеджер проверяет при сдаче. task — только сделанное в задаче: её требования и её код; flow — весь
// пользовательский сценарий возможности целиком, вместе с частями, которые были до задачи: сломанное в нём он тоже вернёт
export const PM_SCOPES = ['task', 'flow'] as const;
export type PmScope = (typeof PM_SCOPES)[number];
// Как он проверяет. Браузер на приёмке есть только у задачи с меткой браузера (её ставит планирование), остальные
// проверяются по коду. auto — с браузером вживую, если получится; code — только по коду, без запуска; live — задача
// с браузером без живой проверки не принимается
export const PM_CHECKS = ['auto', 'code', 'live'] as const;
export type PmCheck = (typeof PM_CHECKS)[number];
// Что он возвращает. blocking — только то, без чего пользоваться нельзя или нарушено требование; complete — всё
// недостающее по требованиям, слоям и аспектам
export const PM_STRICTNESS = ['blocking', 'complete'] as const;
export type PmStrictness = (typeof PM_STRICTNESS)[number];

// Продакт-менеджер приёмки: до работы над возможностью пишет требования, сверяя их с целью проекта, после сдачи
// решает, готова ли она. models — его модель у агентов очереди (как у ревью), без записи — профиль «Планирование».
// maxReturns — сколько раз он может вернуть задачу на доработку, дальше она блокируется и ждёт человека.
// aspects и criteria — по чему он судит: аспекты качества и эталон человека
const pmObject = z.object({
  enabled: z.boolean(),
  models: z.array(tagModelSchema).max(20),
  maxReturns: z.number().int().min(0).max(10),
  scope: z.enum(PM_SCOPES).default('task'),
  check: z.enum(PM_CHECKS).default('auto'),
  strictness: z.enum(PM_STRICTNESS).default('complete'),
  aspects: z.array(z.string().trim().min(1).max(200)).max(12).default(defaultAcceptanceAspects),
  criteria: z.string().max(4000).default(''),
});
export type AcceptancePmSettings = z.infer<typeof pmObject>;
export function defaultAcceptancePm(): AcceptancePmSettings {
  return {
    enabled: true,
    models: [],
    maxReturns: 2,
    scope: 'task',
    check: 'auto',
    strictness: 'complete',
    aspects: defaultAcceptanceAspects(),
    criteria: '',
  };
}

// Что техревьюер смотрит в повторном круге. round — только коммиты после прошлого круга; task — весь код задачи
// каждый раз: дороже, но видит, как исправления легли на остальное
export const TECH_REVIEW_SCOPES = ['round', 'task'] as const;
export type TechReviewScope = (typeof TECH_REVIEW_SCOPES)[number];
// Порог возврата: inherit — как в «Ревью кода», иначе свой
export const SEVERITY_INHERIT = 'inherit';
// Техническое ревью сданной возможности: ревьюер смотрит только её коммиты. models — его модель у агентов очереди;
// агент без записи берёт модель «Ревью кода», без неё — профиль «Планирование». Свой счётчик возвратов: технические
// доработки не съедают круги продакт-менеджера. rules дописываются к правилам «Ревью кода», а не заменяют их
const techReviewObject = z.object({
  enabled: z.boolean(),
  models: z.array(tagModelSchema).max(20).default([]),
  maxReturns: z.number().int().min(0).max(10),
  scope: z.enum(TECH_REVIEW_SCOPES).default('round'),
  minSeverity: z.enum([SEVERITY_INHERIT, ...REVIEW_SEVERITIES]).default(SEVERITY_INHERIT),
  rules: z.string().max(4000).default(''),
});
export type AcceptanceTechReviewSettings = z.infer<typeof techReviewObject>;
export const DEFAULT_ACCEPTANCE_TECH_REVIEW: AcceptanceTechReviewSettings = {
  enabled: true,
  models: [],
  maxReturns: 2,
  scope: 'round',
  minSeverity: SEVERITY_INHERIT,
  rules: '',
};

// Приёмка в режиме complete: агент сдаёт законченную возможность, её проверяют техревьюер и продакт-менеджер; идёт,
// если включён хотя бы один. Прежний вид держал общий переключатель и аспекты с критериями на уровне приёмки:
// выключенная приёмка читается как оба выключенных, аспекты и критерии переходят продакт-менеджеру
const acceptanceObject = z.object({
  pm: pmObject.default(defaultAcceptancePm),
  techReview: techReviewObject.default(DEFAULT_ACCEPTANCE_TECH_REVIEW),
});
export type AcceptanceSettings = z.infer<typeof acceptanceObject>;
export function defaultAcceptance(): AcceptanceSettings {
  return { pm: defaultAcceptancePm(), techReview: DEFAULT_ACCEPTANCE_TECH_REVIEW };
}
const legacyAcceptanceSchema = z.object({
  enabled: z.boolean(),
  aspects: z.array(z.string()).optional(),
  criteria: z.string().optional(),
  pm: z.record(z.unknown()).optional(),
  techReview: z.record(z.unknown()).optional(),
});
export const acceptanceSchema = z
  .preprocess(value => {
    const legacy = legacyAcceptanceSchema.safeParse(value);
    if (!legacy.success) return value;
    const { enabled, aspects, criteria, pm, techReview } = legacy.data;
    return {
      pm: {
        ...defaultAcceptancePm(),
        ...pm,
        ...(aspects ? { aspects } : {}),
        ...(criteria !== undefined ? { criteria } : {}),
        ...(enabled ? {} : { enabled: false }),
      },
      techReview: {
        ...DEFAULT_ACCEPTANCE_TECH_REVIEW,
        ...techReview,
        ...(enabled ? {} : { enabled: false }),
      },
    };
  }, acceptanceObject)
  .default(defaultAcceptance);

// Кто ставит новые задачи. agent — агент сам дописывает задачи и планирует на пустом бэклоге; pm — продакт-менеджер
// планирует на пустом бэклоге, а агент только делит свою задачу; human — задачи ставит только человек, на пустом
// бэклоге цикл останавливается
export const NEW_TASK_SOURCES = ['agent', 'pm', 'human'] as const;
export type NewTaskSource = (typeof NEW_TASK_SOURCES)[number];

// Что планирование (агент или продакт-менеджер) может делать со стоящими задачами. none — только заводить новые;
// order — ещё менять порядок: «после», solo, место в бэклоге; all — и название, описание, метки. Удаляет задачи только
// человек. Правки планирования откатываются вместе с его итерацией
export const PLAN_EDIT_MODES = ['none', 'order', 'all'] as const;
export type PlanEditMode = (typeof PLAN_EDIT_MODES)[number];

// Проверка сделанных задач человеком. scope: marked — только задачи с меткой check (переключатель «Проверяю я» в
// карточке), all — все задачи. wait: dependents — пока задача ждёт проверки, ждут только задачи «после» неё, цикл
// делает остальное; loop — цикл не берёт новой работы, пока есть непроверенные задачи
export const HUMAN_CHECK_SCOPES = ['marked', 'all'] as const;
export type HumanCheckScope = (typeof HUMAN_CHECK_SCOPES)[number];
export const HUMAN_CHECK_WAITS = ['dependents', 'loop'] as const;
export type HumanCheckWait = (typeof HUMAN_CHECK_WAITS)[number];
export const humanCheckSchema = z
  .object({ scope: z.enum(HUMAN_CHECK_SCOPES), wait: z.enum(HUMAN_CHECK_WAITS) })
  .default({ scope: 'marked', wait: 'dependents' });
export type HumanCheckSettings = z.infer<typeof humanCheckSchema>;
export const DEFAULT_HUMAN_CHECK: HumanCheckSettings = { scope: 'marked', wait: 'dependents' };

function defaultWorkflowValue() {
  return {
    delivery: 'iterative' as const,
    layers: defaultDeliveryLayers(),
    content: 'sample' as const,
    newTasks: 'agent' as const,
    planEdits: 'order' as const,
    humanCheck: DEFAULT_HUMAN_CHECK,
    acceptance: defaultAcceptance(),
  };
}
export const workflowSchema = z
  .object({
    delivery: z.enum(DELIVERY_MODES),
    layers: z.array(z.string().trim().min(1).max(200)).min(1).max(12),
    content: z.enum(CONTENT_SCOPES),
    newTasks: z.enum(NEW_TASK_SOURCES),
    planEdits: z.enum(PLAN_EDIT_MODES).default('order'),
    humanCheck: humanCheckSchema,
    acceptance: acceptanceSchema,
  })
  .default(defaultWorkflowValue);
export type WorkflowSettings = z.infer<typeof workflowSchema>;
export function defaultWorkflow(): WorkflowSettings {
  return defaultWorkflowValue();
}

// Приёмка идёт, только если возможности доводятся до конца и есть кому принимать
export function acceptanceActive(workflow: WorkflowSettings): boolean {
  const { pm, techReview } = workflow.acceptance;
  return workflow.delivery === 'complete' && (pm.enabled || techReview.enabled);
}

// Продакт-менеджер есть только в приёмке режима complete
export function pmActive(workflow: WorkflowSettings): boolean {
  return workflow.delivery === 'complete' && workflow.acceptance.pm.enabled;
}

// Кто на деле ставит задачи: выбранный продакт-менеджер, которого нет (выключен или режим не complete), уступает агенту
export function taskAuthor(workflow: WorkflowSettings): NewTaskSource {
  return workflow.newTasks === 'pm' && !pmActive(workflow) ? 'agent' : workflow.newTasks;
}

// Метка задач, которые вернула приёмка: недостающее в сданной возможности
export const ACCEPTANCE_TAG = 'acceptance';

// Браузер (Claude in Chrome) в сессиях: tagged — задачам с меткой, у которой он включён; always — всем задачам
// и починкам; never — никому, даже с меткой
export const BROWSER_MODES = ['tagged', 'always', 'never'] as const;
export type BrowserMode = (typeof BROWSER_MODES)[number];
export const browserSchema = z.object({ mode: z.enum(BROWSER_MODES) }).default({ mode: 'tagged' });
export type BrowserSettings = z.infer<typeof browserSchema>;
export const DEFAULT_BROWSER: BrowserSettings = { mode: 'tagged' };

// Проверка новых задач после итерации: дешёвая модель профиля «Отчёт» сверяет их с фокусом проекта,
// заблокированными задачами и своими правилами человека
export const BACKLOG_REVIEW_ACTIONS = ['block', 'flag'] as const;
export type BacklogReviewAction = (typeof BACKLOG_REVIEW_ACTIONS)[number];
export const backlogReviewSchema = z
  .object({
    enabled: z.boolean(),
    // block — отклонённая задача блокируется с причиной; flag — остаётся, человек получает предупреждение
    action: z.enum(BACKLOG_REVIEW_ACTIONS),
    checkFocus: z.boolean(),
    checkBlocked: z.boolean(),
    // Свои правила проверки, например «не заводить задачи на документацию»
    rules: z.string().max(4000),
  })
  .default({ enabled: false, action: 'block', checkFocus: true, checkBlocked: true, rules: '' });
export type BacklogReviewSettings = z.infer<typeof backlogReviewSchema>;

// Префикс веток запуска, пока проект не задал свой
export const BRANCH_PREFIX = 'autopilot';

// Куда коммитит цикл: current — в текущие ветки репозиториев; run — в новую ветку запуска с префиксом (тихий режим,
// основные ветки не тронуты); task — каждая задача бэклога в своей ветке по шаблону, имя по смыслу задачи
export const BRANCH_MODES = ['current', 'run', 'task'] as const;
export const PUSH_BRANCH_SETS = ['run', 'tasks', 'both'] as const;
export type PushBranchSet = (typeof PUSH_BRANCH_SETS)[number];
export type BranchMode = (typeof BRANCH_MODES)[number];
export const TASK_BRANCH_BASES = ['stack', 'start'] as const;
export type TaskBranchBase = (typeof TASK_BRANCH_BASES)[number];
export const TASK_BRANCH_PATTERN = '{type}/{slug}';
// Пожелания к коммитам нового проекта: Conventional Commits. Человек правит их под свой проект или стирает
export function defaultCommitRules(): string {
  return t('config:defaults.commitRules');
}

const gitSettingsObject = z.object({
  // Шаблон ветки задачи: {type} — вид изменения (feat, fix, refactor…), {slug} — короткое имя задачи латиницей
  taskBranchPattern: z
    .string()
    .trim()
    .regex(/^[\w./{}-]+$/)
    .refine(pattern => pattern.includes('{slug}'), v('branchSlug')),
  // stack — ветка задачи от ветки прошлой задачи (видит её код); start — от ветки, где начался запуск
  taskBranchBase: z.enum(TASK_BRANCH_BASES),
  // Пожелания человека к коммитам и веткам своими словами, попадают в промпт каждой сессии, которая коммитит
  commitRules: z.string().max(4000),
});
function defaultGit() {
  return {
    taskBranchPattern: TASK_BRANCH_PATTERN,
    taskBranchBase: 'stack' as const,
    commitRules: defaultCommitRules(),
  };
}
// Прежний переключатель Conventional Commits становится текстом пожеланий: включённый без своих пожеланий — правила
// по умолчанию, выключенный — только свои пожелания
export const gitSettingsSchema = z
  .preprocess(value => {
    if (typeof value !== 'object' || value === null || !('conventionalCommits' in value))
      return value;
    const { conventionalCommits, ...rest } = value;
    const rules =
      'commitRules' in rest && typeof rest.commitRules === 'string' ? rest.commitRules : '';
    return {
      ...rest,
      commitRules: conventionalCommits === false || rules.trim() ? rules : defaultCommitRules(),
    };
  }, gitSettingsObject)
  .default(defaultGit);
export type GitSettings = z.infer<typeof gitSettingsSchema>;

export const LIMIT_RETURN_MODES = ['probe', 'stay'] as const;
export type LimitReturnMode = (typeof LIMIT_RETURN_MODES)[number];

const loopSettingsObject = z.object({
  iterationTimeoutMin: z
    .number()
    .int()
    .min(5)
    .max(24 * 60),
  maxConsecutiveFails: z.number().int().min(1).max(100),
  fixAttempts: z.number().int().min(0).max(10),
  idlePauseMin: z
    .number()
    .int()
    .min(0)
    .max(24 * 60),
  failPauseSec: z.number().int().min(0).max(3600),
  limitProbeMin: z
    .number()
    .int()
    .min(1)
    .max(24 * 60),
  branchPrefix: z
    .string()
    .trim()
    .min(1)
    .regex(/^[\w./-]+$/)
    .default(BRANCH_PREFIX),
  branchMode: z.enum(BRANCH_MODES),
  preventSleep: z.boolean(),
  autoCompactTokens: z.number().int().min(20_000).max(1_000_000),
  // Лимиты одного запуска: дойдя до них, цикл останавливается сам. 0 — без лимита.
  // Значения по умолчанию держат совместимость с config.json, записанными до появления лимитов
  maxIterationsPerRun: z.number().int().min(0).max(10_000).default(0),
  maxCostPerRunUsd: z.number().min(0).max(100_000).default(0),
  // Лимит подписки без запасного агента (или у обоих): true — завершить запуск, false — ждать сброса
  stopOnLimit: z.boolean().default(false),
  // Когда агент очереди упёрся в лимит и работу взял следующий: probe — пробовать его снова раз в limitProbeMin,
  // stay — не возвращаться к нему до конца запуска (не тратить сессии на проверку сброса)
  limitReturn: z.enum(LIMIT_RETURN_MODES).default('probe'),
  // Потолок расхода одной сессии агента (Claude Code останавливает сессию сам); 0 — без потолка
  maxSessionCostUsd: z.number().min(0).max(10_000).default(0),
  // Задача, откатившаяся столько раз подряд, помечается заблокированной, и цикл берёт следующую: не жжём токены
  // об одну и ту же стену. 0 — решает агент по failures.md
  maxTaskRollbacks: z.number().int().min(0).max(20).default(2),
  // Рабочее окно: вне него цикл ждёт начала окна. Время местное, окно может переходить через полночь
  schedule: z
    .object({
      enabled: z.boolean(),
      from: z.string().regex(/^\d{2}:\d{2}$/),
      to: z.string().regex(/^\d{2}:\d{2}$/),
      // Дни недели: 0 — воскресенье … 6 — суббота
      days: z.array(z.number().int().min(0).max(6)),
    })
    .default({ enabled: false, from: '23:00', to: '08:00', days: [0, 1, 2, 3, 4, 5, 6] }),
  // Ноутбук без зарядки: новая итерация не начинается, пока питание не вернётся
  pauseOnBattery: z.boolean().default(false),
  // Итерация дороже медианы недавних во столько раз считается подозрительно дорогой; 0 — не следить
  costAlertFactor: z.number().min(0).max(50).default(3),
  // Итерация идёт дольше медианы недавних во столько раз: запись в журнал и уведомление; 0 — не следить
  durationAlertFactor: z.number().min(0).max(50).default(3),
  backlogReview: backlogReviewSchema,
  // После запуска ветка отправляется в origin каждого репозитория, где он есть. Выключено: это действие наружу
  pushBranch: z.boolean().default(false),
  // Какие ветки уходят в origin при режиме «ветка на задачу»: run — только ветка запуска, tasks — только ветки задач
  // (например, ради PR по каждой задаче), both — обе. Без веток задач уходит ветка запуска
  pushBranches: z.enum(PUSH_BRANCH_SETS).default('both'),
  // Агенту можно самому пушить (git push, gh pr create). Выключено: попытка обрывается, отправку решает человек или цикл
  agentPush: z.boolean().default(false),
  // Агенту можно вливать в основные ветки (git merge, переход на main или master, gh pr merge). Выключено: обрывается
  agentMerge: z.boolean().default(false),
  // Агент подписывает свои коммиты соавтором (Co-Authored-By). Выключено: коммиты только от имени человека
  coAuthor: z.boolean().default(false),
  // Принятые коммиты получают трейлер Shipped-With со ссылкой на Autopilot. Дописывает цикл после принятия итерации,
  // не агент: подпись есть у каждого коммита, автор и содержимое не меняются
  trailer: z.boolean().default(true),
  git: gitSettingsSchema,
  // Агент столько минут без событий (висит на команде или ожидании): запись в журнал и уведомление; 0 — не следить
  silenceAlertMin: z
    .number()
    .int()
    .min(0)
    .max(24 * 60)
    .default(15),
  // Запрещённые команды: регулярные выражения по тексту вызова инструмента. Попавшую команду цикл обрывает
  // и продолжает сессию с объяснением запрета
  bannedCommands: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .refine(pattern => isValidPattern(pattern), v('regex')),
    )
    .default([]),
});
// Прежние настройки веток (новая ветка на запуск и ветки задач отдельными переключателями) читаются одним режимом
export const loopSettingsSchema = z.preprocess(value => {
  if (typeof value !== 'object' || value === null || 'branchMode' in value) return value;
  const newBranchPerRun = 'newBranchPerRun' in value ? value.newBranchPerRun : true;
  const git = 'git' in value ? value.git : null;
  const taskBranches =
    typeof git === 'object' && git !== null && 'taskBranches' in git && git.taskBranches === true;
  const branchMode: BranchMode = taskBranches
    ? 'task'
    : newBranchPerRun === false
      ? 'current'
      : 'run';
  return { ...value, branchMode };
}, loopSettingsObject);

// Шаблон запрещённой команды: проверка общая для схемы и формы настроек
export function isValidPattern(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}
export type LoopSettings = z.infer<typeof loopSettingsSchema>;

// Агент цикла: Claude Code, Codex, OpenCode или любой CLI, который принимает промпт на stdin
export const AGENT_PROVIDERS = ['claude', 'codex', 'opencode', 'custom'] as const;
export const agentProviderSchema = z.enum(AGENT_PROVIDERS);
export type AgentProvider = z.infer<typeof agentProviderSchema>;

// Как свой CLI сообщает о лимите подписки: регулярное выражение по последним строкам вывода и stderr и коды
// выхода. Встроенные тексты лимитов Claude и Codex проверяются всегда, эти — в дополнение
export const customLimitFields = {
  limitPattern: z
    .string()
    .trim()
    .max(400)
    .refine(pattern => isValidPattern(pattern), v('regex'))
    .default(''),
  limitExitCodes: z.array(z.number().int().min(1).max(255)).max(10).default([]),
};

// Свой CLI: команда и аргументы с подстановками {model}, {effort}, {cwd}; промпт приходит на stdin, ответ — stdout
export const customAgentSchema = z.object({
  // Имя для журнала, уведомлений и очереди; без него агент зовётся командой
  name: z.string().trim().max(40).nullable().default(null),
  command: z.string().trim().min(1),
  args: z.array(z.string()),
  ...customLimitFields,
});
export type CustomAgent = z.infer<typeof customAgentSchema>;

const modelProfilesObject = z.object({
  task: modelProfileSchema,
  simple: modelProfileSchema,
  // Сложная задача (метка [hard]): архитектура, сквозная возможность через несколько частей
  hard: modelProfileSchema,
  plan: modelProfileSchema,
  fix: modelProfileSchema,
  // Пересказ отчёта: короткий ответ без инструментов, хватает самой дешёвой модели
  summary: modelProfileSchema.default({ model: 'haiku', effort: 'low' }),
});
// Конфигурации до профиля «Сложная задача» берут для него модель обычной задачи: у агента она точно есть
export const modelProfilesSchema = z.preprocess(value => {
  if (typeof value !== 'object' || value === null || 'hard' in value || !('task' in value))
    return value;
  return { ...value, hard: value.task };
}, modelProfilesObject);
export type ModelProfiles = z.infer<typeof modelProfilesObject>;

// Запасной агент: подменяет предыдущего в очереди, пока у того действует лимит подписки. У него свои модели по профилям,
// поэтому метки задач выбирают профиль у любого из двух агентов, и свои аргументы: флаги одного CLI другой не поймёт
const fallbackAgentObject = z.object({
  provider: agentProviderSchema,
  custom: customAgentSchema.nullable().default(null),
  models: modelProfilesSchema,
  extraArgs: z.array(z.string()).default([]),
});

// Прежний вид { provider, model, effort } с одной моделью на все сессии читается как одинаковые профили
export const fallbackAgentSchema = z.preprocess(value => {
  if (typeof value !== 'object' || value === null || 'models' in value) return value;
  const legacy = z
    .object({ provider: z.enum(['claude', 'codex']), model: z.string(), effort: effortSchema })
    .safeParse(value);
  if (!legacy.success) return value;
  const profile = { model: legacy.data.model, effort: legacy.data.effort };
  return {
    provider: legacy.data.provider,
    models: {
      task: profile,
      simple: profile,
      hard: profile,
      plan: profile,
      fix: profile,
      summary: profile,
    },
  };
}, fallbackAgentObject);
export type FallbackAgent = z.infer<typeof fallbackAgentObject>;

// Аккаунт (подписка) одного агента: своя папка входа CLI и свои переменные окружения. Паролей и токенов
// Autopilot не заводит — вход выполняется самим CLI в этой папке
const agentAccountSchema = z.object({
  name: z.string().max(40).default(''),
  home: z.string().max(500).default(''),
  env: z.record(z.string()).default({}),
});
export type AgentAccount = z.infer<typeof agentAccountSchema>;

// Аккаунты одного агента очереди (по ключу agentKey): первый — активный, остальные подменяют его при лимите
const agentAccountsSchema = z.object({
  agent: z.string(),
  autoSwitch: z.boolean().default(true),
  list: z.array(agentAccountSchema).default([]),
});
export type AgentAccounts = z.infer<typeof agentAccountsSchema>;

// Агент, который ведёт сессию: основной из корня конфигурации или запасной
export interface AgentSetup {
  // Нет — вход CLI по умолчанию
  account?: AgentAccount;
  provider: AgentProvider;
  custom: CustomAgent | null;
  models: ModelProfiles;
  extraArgs: string[];
}

export function primaryAgent(config: ProjectConfig): AgentSetup {
  return {
    provider: config.agent.provider,
    custom: config.agent.custom,
    models: config.models,
    extraArgs: config.agent.extraArgs,
  };
}

// Ключ агента для моделей меток: встроенный — по имени, свой — по команде, она переживает перестановку очереди
export function agentKey(agent: Pick<AgentSetup, 'provider' | 'custom'>): string {
  return agent.provider === 'custom' ? `custom:${agent.custom?.command ?? ''}` : agent.provider;
}

// Очередь с аккаунтами: сначала все аккаунты агента, потом следующий агент. Без автопереключения — только первый
export function withAccounts(chain: AgentSetup[], accounts: AgentAccounts[]): AgentSetup[] {
  return chain.flatMap(setup => {
    const own = accounts.find(item => item.agent === agentKey(setup));
    if (!own || own.list.length === 0) return [setup];
    const used = own.autoSwitch ? own.list : own.list.slice(0, 1);
    return used.map(account => ({ ...setup, account }));
  });
}

// Ключ лимита: у каждого аккаунта он свой, иначе лимит одной подписки выключил бы все
export function limitKey(setup: AgentSetup): string {
  const { account } = setup;
  return account
    ? JSON.stringify([agentKey(setup), account.name, account.home, account.env])
    : agentKey(setup);
}

// Модель сессии у агента: своя модель метки задачи, иначе модель профиля этого агента
export function sessionModel(
  agent: AgentSetup,
  profile: ModelProfileKey,
  tagModels: TagModel[],
): ModelProfile {
  const key = agentKey(agent);
  return tagModels.find(item => item.agent === key) ?? agent.models[profile];
}

// Очередь агентов по порядку подмены: основной, затем запасные
export function agentChain(config: ProjectConfig): AgentSetup[] {
  return [primaryAgent(config), ...config.agent.fallbacks];
}

// Документация проекта, которую своя итерация раз в everyIterations задач с коммитами сверяет с кодом и оптимизирует:
// файлы агентов (CLAUDE.md, AGENTS.md), README, docs/… — пути от корня каждого репозитория. 0 — не сверять
export const DOCS_AGENT_FILES: Record<Exclude<AgentProvider, 'custom'>, string> = {
  claude: 'CLAUDE.md',
  codex: 'AGENTS.md',
  opencode: 'AGENTS.md',
};
const docsPathSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[\w./*-]+$/, v('docPath'));
export const DOCS_SCOPES = ['auto', 'listed'] as const;
const docsObject = z.object({
  // auto — агент сам находит документацию проекта, файлы списка обязательны; listed — только файлы списка
  scope: z.enum(DOCS_SCOPES).default('auto'),
  files: z.array(docsPathSchema).min(1).max(12),
  // Оптимизировать: убирать повторы между файлами и устаревшее, держать коротко — документ читает каждая сессия
  optimize: z.boolean(),
  everyIterations: z.number().int().min(0).max(100),
});
export const DEFAULT_DOCS: z.infer<typeof docsObject> = {
  scope: 'auto',
  files: ['CLAUDE.md', 'AGENTS.md'],
  optimize: true,
  everyIterations: 10,
};
// Прежний вид { file, everyIterations } с одним файлом читается как список из одного файла
export const docsSchema = z
  .preprocess(value => {
    const legacy = z.object({ file: z.string(), everyIterations: z.number() }).safeParse(value);
    return legacy.success && !(typeof value === 'object' && value !== null && 'files' in value)
      ? {
          scope: 'auto',
          files: [legacy.data.file],
          optimize: true,
          everyIterations: legacy.data.everyIterations,
        }
      : value;
  }, docsObject)
  .default(DEFAULT_DOCS);
export type DocsSettings = z.infer<typeof docsObject>;

// Файл, который агент читает сам, должен быть в документации: смена агента добавляет его, свои файлы человека не трогает
export function withAgentDocs(files: string[], provider: AgentProvider): string[] {
  if (provider === 'custom') return files;
  const own = DOCS_AGENT_FILES[provider];
  return files.includes(own) ? files : [...files, own];
}

// Пути, которые агент не трогает: write — не менять, all — не менять и не читать. Шаблон от корня каждого
// репозитория в стиле git (* и **); шаблон без слэша действует в любой папке (.env* — все .env файлы)
export const PROTECTED_ACCESS = ['write', 'all'] as const;
export const protectedPathSchema = z.object({
  pattern: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine(value => !value.split('/').includes('..') && !value.startsWith('/'), v('repoPath')),
  access: z.enum(PROTECTED_ACCESS),
});
export type ProtectedPath = z.infer<typeof protectedPathSchema>;

// Шаблон пути для git (pathspec :(glob)) и правил Claude: без слэша — в любой папке
export function protectedGlob(pattern: string): string {
  return pattern.includes('/') ? pattern.replace(/^\.\//, '') : `**/${pattern}`;
}

// Память цикла (decisions.md, analysis.md): агент читает её почти каждую итерацию. Разросшийся файл цикл сам
// сжимает дешёвой моделью после итерации; оригинал остаётся в logs
export const memorySchema = z
  .object({
    // Порог сжатия в токенах; 0 — не сжимать
    compactTokens: z.number().int().min(0).max(200_000),
  })
  .default({ compactTokens: 12_000 });
export const DEFAULT_MEMORY = { compactTokens: 12_000 };
export type MemorySettings = z.infer<typeof memorySchema>;

// Независимое ревью кода. Что: новые коммиты каждого репозитория после отметки прошлого ревью (первое ревью — от
// ответвления от основной ветки), либо весь проект — аудит. Кто: очередь ревьюеров из агентов проекта, у каждого своя
// модель ревью; лимит у одного передаёт ревью следующему. Код ревьюер не правит; находки не ниже minSeverity встают
// задачами [review] в начало бэклога, и цикл исправляет их первыми
export const REVIEW_TAG = 'review';
// new — коммиты, которых ещё не видел ни один ревьюер; project — весь проект целиком
export const REVIEW_SCOPES = ['new', 'project'] as const;
export type ReviewScopeKind = (typeof REVIEW_SCOPES)[number];
const codeReviewObject = z.object({
  enabled: z.boolean(),
  // Автоматически: раз во столько итераций с коммитами. Вручную — кнопкой «Ревью» в любой момент
  everyIterations: z.number().int().min(1).max(100),
  // Первый ревьюер: auto — агент другого провайдера, чем основной (чужая модель не повторяет слепые пятна автора),
  // либо ключ агента очереди (agentKey). Остальные агенты очереди — его запасные при лимите
  reviewer: z.string().trim().min(1),
  // Модель и усилие ревью у агентов очереди; агент без записи ревьюит моделью своего профиля «Планирование»
  models: z.array(tagModelSchema).max(20),
  minSeverity: z.enum(REVIEW_SEVERITIES),
  // Свои правила ревью человека: на что смотреть, что не считать ошибкой
  rules: z.string().max(4000),
});
export type CodeReviewSettings = z.infer<typeof codeReviewObject>;
export const REVIEWER_AUTO = 'auto';
export const DEFAULT_CODE_REVIEW: CodeReviewSettings = {
  enabled: false,
  everyIterations: 5,
  reviewer: REVIEWER_AUTO,
  models: [],
  minSeverity: 'major',
  rules: '',
};
// Первый вид настроек (номер агента, одна модель на всех) читается как auto без своих моделей
export const codeReviewSchema = z
  .preprocess(value => {
    if (typeof value !== 'object' || value === null || 'models' in value) return value;
    return { ...DEFAULT_CODE_REVIEW, ...value, reviewer: REVIEWER_AUTO, models: [] };
  }, codeReviewObject)
  .default(() => ({ ...DEFAULT_CODE_REVIEW }));

// Модели техревью задачи: свои записи, а у агентов без них — модели «Ревью кода»
export function techReviewModels(config: ProjectConfig): TagModel[] {
  const own = config.workflow.acceptance.techReview.models;
  return [
    ...own,
    ...config.review.models.filter(item => !own.some(entry => entry.agent === item.agent)),
  ];
}

// Настройки ревью для техревью задачи: порог свой или из «Ревью кода», правила — общие и свои поверх них
export function techReviewSettings(config: ProjectConfig): CodeReviewSettings {
  const { minSeverity, rules } = config.workflow.acceptance.techReview;
  return {
    ...config.review,
    minSeverity: minSeverity === SEVERITY_INHERIT ? config.review.minSeverity : minSeverity,
    rules: [config.review.rules.trim(), rules.trim()].filter(Boolean).join('\n\n'),
  };
}

export interface ReviewerSetup {
  setup: AgentSetup;
  model: string;
  effort: Effort;
}

// Очередь ревьюеров по порядку: первый ревьюер, затем остальные агенты проекта на случай его лимита. models — чьи
// модели брать: ревью кода (по умолчанию) или продакт-менеджера приёмки; агент без записи — профиль «Планирование»
export function reviewerQueue(
  config: ProjectConfig,
  models: TagModel[] = config.review.models,
): ReviewerSetup[] {
  const chain = agentChain(config);
  const primary = chain[0];
  const settings = config.review;
  const first =
    settings.reviewer === REVIEWER_AUTO
      ? (chain.find(setup => setup.provider !== primary?.provider) ?? primary)
      : (chain.find(setup => agentKey(setup) === settings.reviewer) ?? primary);
  const ordered = first ? [first, ...chain.filter(setup => setup !== first)] : chain;
  return ordered.map(setup => {
    const own = models.find(item => item.agent === agentKey(setup));
    return {
      setup,
      model: own?.model ?? setup.models.plan.model,
      effort: own?.effort ?? setup.models.plan.effort,
    };
  });
}

// Параллельная работа: слоты — копии репозиториев (git worktree), в каждом своя задача и свой агент. Готовая задача
// встаёт в очередь слияния: перебазирование на свежую основную ветку, проверки на результате и перемотка ветки вперёд,
// по одной за раз. Один слот — обычный цикл в самих репозиториях, без копий и очереди
export const MAX_SLOTS = 6;
// auto — сливать после зелёных проверок; manual — ждать кнопки человека в окне или Telegram
export const MERGE_GATES = ['auto', 'manual'] as const;
export type MergeGate = (typeof MERGE_GATES)[number];
// Когда выполнять команду подготовки копии: при её создании или перед каждой задачей
export const SETUP_WHEN = ['create', 'task'] as const;
export type SetupWhen = (typeof SETUP_WHEN)[number];

// Порт, который нужен проекту (dev-сервер, API): каждый слот получает свой — base + шаг × номер слота, занятый
// пропускается. Агент, проверки и подготовка видят его в переменной env и подстановке {port:name}
export const slotPortSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[a-z][\w-]*$/i, v('portName'))
    .max(30),
  env: z
    .string()
    .trim()
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, v('envName'))
    .max(60),
  base: z.number().int().min(1024).max(65_000),
});
export type SlotPort = z.infer<typeof slotPortSchema>;

const parallelObject = z.object({
  slots: z.number().int().min(1).max(MAX_SLOTS),
  merge: z.enum(MERGE_GATES),
  // Подготовка копии: установка зависимостей и подобное (npm ci). Пусто — копия готова сразу
  setup: z.string().max(2000),
  // Окружение слота на запуск: команда поднимает серверы проекта из копии на портах слота (контейнеры, API, клиент)
  // и возвращается, когда они готовы; stop гасит их в конце запуска. Пусто — серверы общие, свои не поднимаются
  start: z.string().max(2000).default(''),
  stop: z.string().max(2000).default(''),
  // Папки, которые новая копия берёт из папки проекта, а не ставит заново (зависимости, кэши сборки): путь
  // относительно каждого репозитория. Копия клонирует файлы, где система умеет; нет такой папки у репозитория — пропуск
  copyDirs: z
    .array(
      z
        .string()
        .trim()
        .regex(/^(?![\\/])(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[\w.@/\\-]+$/, v('copyDir'))
        .max(200),
    )
    .max(20)
    .default(['node_modules']),
  setupWhen: z.enum(SETUP_WHEN),
  // Сессии с браузером (задачи с меткой браузера, приёмка в живом приложении) идут по одному слоту за раз: приложение
  // проекта обычно поднимается на общих базе, очередях и портах, и два запуска мешают друг другу. Код остальные
  // слоты пишут дальше
  liveAlone: z.boolean().default(true),
  // Дозаправка: свободный слот, которому нечего взять, потому что готовые задачи ждут занятый браузер, зовёт
  // продакт-менеджера завести задачи без браузера. За запуск — не больше refillMax раз; пустой ответ ставит
  // дозаправку на паузу, пока какая-нибудь задача не уйдёт со слота
  refill: z.boolean().default(false),
  refillMax: z.number().int().min(1).max(50).default(3),
  ports: z
    .array(slotPortSchema)
    .max(10)
    .refine(ports => new Set(ports.map(port => port.name)).size === ports.length, v('portUnique')),
  portStep: z.number().int().min(1).max(1000),
  // Задачи с этими метками идут одни: пока такая работает, другие слоты новых задач не берут (миграции, общая база)
  exclusiveTags: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\w-]+$/)
        .max(40),
    )
    .max(20),
});
export type ParallelSettings = z.infer<typeof parallelObject>;
export const DEFAULT_PARALLEL: ParallelSettings = {
  slots: 1,
  merge: 'auto',
  setup: '',
  copyDirs: ['node_modules'],
  setupWhen: 'create',
  start: '',
  stop: '',
  liveAlone: true,
  refill: false,
  refillMax: 3,
  ports: [],
  portStep: 10,
  exclusiveTags: ['db', 'migration'],
};
export const parallelSchema = parallelObject.default(DEFAULT_PARALLEL);

export const projectConfigSchema = z.object({
  version: z.literal(1),
  // Вид проекта; config.json до появления видов — код
  kind: projectKindSchema.default('code'),
  name: z.string().trim().min(1).max(80),
  idea: z.string(),
  goals: z.string(),
  // Рабочая папка агента относительно корня; остальные репозитории подключаются через --add-dir
  workDir: z.string().trim().min(1),
  repos: z.array(repoConfigSchema).min(1),
  models: modelProfilesSchema,
  tagRules: z.array(tagRuleSchema),
  subagents: z.array(subagentSchema).default([]),
  protectedPaths: z.array(protectedPathSchema).max(100).default([]),
  // Свои подстановки для промптов: {{имя}} заменяется значением. Встроенные имена ({{repos}} и др.) не перекрываются
  docs: docsSchema,
  memory: memorySchema,
  review: codeReviewSchema,
  workflow: workflowSchema,
  // Настройки видео-конвейера; null у проектов кода
  content: contentSchema,
  browser: browserSchema,
  // Какие задачи агент заводит сам при планировании и разбиении; уже стоящие в бэклоге делаются как есть
  focus: z
    .array(z.enum(TASK_FOCUS_KINDS))
    .min(1)
    .default([...TASK_FOCUS_KINDS]),
  variables: z
    .record(z.string().regex(/^[a-zA-Z][\w]*$/, v('variableName')), z.string())
    .default({}),
  loop: loopSettingsSchema,
  parallel: parallelSchema,
  agent: z.preprocess(
    // Прежний единственный запасной агент (поле fallback) становится первым в очереди
    value => {
      if (
        typeof value !== 'object' ||
        value === null ||
        'fallbacks' in value ||
        !('fallback' in value)
      )
        return value;
      const { fallback, ...rest } = value;
      return { ...rest, fallbacks: fallback ? [fallback] : [] };
    },
    z.object({
      // По умолчанию Claude: config.json, записанные до выбора агента, читаются как раньше
      provider: agentProviderSchema.default('claude'),
      custom: customAgentSchema.nullable().default(null),
      // Очередь запасных: при лимите сессия переходит к следующему агенту без лимита
      fallbacks: z.array(fallbackAgentSchema).default([]),
      env: z.record(z.string()),
      extraArgs: z.array(z.string()),
      // Несколько подписок одного агента; у проектов без них список пуст
      accounts: z.array(agentAccountsSchema).default([]),
    }),
  ),
});
export type ProjectConfig = z.infer<typeof projectConfigSchema>;

export function defaultLoopSettings(): LoopSettings {
  return {
    iterationTimeoutMin: 90,
    maxConsecutiveFails: 6,
    fixAttempts: 2,
    idlePauseMin: 15,
    failPauseSec: 60,
    limitProbeMin: 30,
    branchPrefix: BRANCH_PREFIX,
    branchMode: 'run',
    preventSleep: true,
    autoCompactTokens: 200_000,
    maxIterationsPerRun: 0,
    maxCostPerRunUsd: 0,
    stopOnLimit: false,
    limitReturn: 'probe',
    maxSessionCostUsd: 0,
    maxTaskRollbacks: 2,
    schedule: { enabled: false, from: '23:00', to: '08:00', days: [0, 1, 2, 3, 4, 5, 6] },
    pauseOnBattery: false,
    costAlertFactor: 3,
    durationAlertFactor: 3,
    backlogReview: {
      enabled: false,
      action: 'block',
      checkFocus: true,
      checkBlocked: true,
      rules: '',
    },
    pushBranch: false,
    pushBranches: 'both',
    agentPush: false,
    agentMerge: false,
    coAuthor: false,
    trailer: true,
    git: defaultGit(),
    silenceAlertMin: 15,
    bannedCommands: [],
  };
}

export const DEFAULT_MODELS: ProjectConfig['models'] = {
  task: { model: 'opus', effort: 'low' },
  simple: { model: 'sonnet', effort: 'medium' },
  hard: { model: 'opus', effort: 'high' },
  plan: { model: 'sonnet', effort: 'medium' },
  fix: { model: 'sonnet', effort: 'medium' },
  summary: { model: 'haiku', effort: 'low' },
};

export const DEFAULT_TAG_RULES: TagRule[] = [
  { tag: 'simple', profile: 'simple', models: [], chrome: false },
  { tag: 'hard', profile: 'hard', models: [], chrome: false },
  { tag: 'ui', models: [], chrome: true },
];

// Правила меток с учётом встроенной [hard]: проекты, созданные до профиля «Сложная задача», получают метку
// без правки конфигурации; своё правило на этот профиль её заменяет
export function effectiveTagRules(rules: TagRule[]): TagRule[] {
  if (rules.some(rule => rule.profile === 'hard' || rule.tag === 'hard')) return rules;
  return [...rules, { tag: 'hard', profile: 'hard', models: [], chrome: false }];
}
