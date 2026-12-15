import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import {
  AGENT_PROVIDERS,
  agentChain,
  agentKey,
  DEFAULT_COMMIT_RULES,
  EFFORTS,
  isValidPattern,
  LIMIT_RETURN_MODES,
  MODEL_PROFILE_KEYS,
  primaryAgent,
  REVIEW_SEVERITIES,
  REVIEWER_AUTO,
  reviewerQueue,
  TASK_BRANCH_BASES,
  TASK_BRANCH_PATTERN,
  TASK_FOCUS_KINDS,
  TASK_FOCUS_LABELS,
  taskAuthor,
  withAgentDocs,
} from '@shared/project-config';
import type {
  AgentProvider,
  AgentSetup,
  BacklogReviewSettings,
  BranchMode,
  Check,
  CheckKind,
  CodeReviewSettings,
  CustomAgent,
  Effort,
  FallbackAgent,
  GitSettings,
  LoopSettings,
  ModelProfile,
  ModelProfileKey,
  ModelProfiles,
  ProjectConfig,
  RepoConfig,
  Subagent,
  TagModel,
  TagRule,
  TaskBranchBase,
  TaskFocusKind,
} from '@shared/project-config';

import { call } from '../lib/api';
import { useEnvironment, useSettings } from '../lib/queries';
import { useDebounced } from '../lib/use-debounced';
import { SEVERITY_CHOICES } from '../lib/vocabulary';

import { AiFieldButton } from './ai-assist';
import { Button, ChoiceCards, Field, IconButton, Input, Select, Switch, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

export const PROFILE_TEXT: Record<ModelProfileKey, { name: string; about: string }> = {
  task: { name: 'Задача', about: 'Основная работа над задачей из бэклога' },
  simple: { name: 'Простая задача', about: 'Задачи с меткой, которая назначает этот профиль' },
  hard: {
    name: 'Сложная задача',
    about: 'Метка [hard]: архитектура, сквозная возможность через несколько частей',
  },
  plan: { name: 'Планирование', about: 'Когда открытых задач нет и агент пишет новые' },
  fix: { name: 'Починка', about: 'Короткая сессия после красной проверки' },
  summary: {
    name: 'Отчёт',
    about: 'Пересказ отчёта по кнопке: один короткий ответ, хватит самой дешёвой модели',
  },
};

// Подсказки моделей по агентам; поле свободное — подойдёт любое имя, которое понимает CLI
const MODEL_SUGGESTIONS: Record<AgentProvider, string[]> = {
  claude: [
    'opus',
    'sonnet',
    'haiku',
    'fable',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'claude-haiku-5-5',
    'claude-fable-5-1',
  ],
  codex: ['gpt-5-codex', 'gpt-5', 'o4-mini'],
  // Модели OpenCode зависят от подключённых провайдеров: список берётся у самого CLI (useModelSuggestions)
  opencode: [],
  custom: [],
};

// Подсказки моделей агента: у OpenCode — то, что он видит сейчас, у остальных — известные имена
function useModelSuggestions(provider: AgentProvider): string[] {
  const opencode = useQuery({
    queryKey: ['opencode-models'],
    queryFn: () => call('app.opencodeModels', null),
    enabled: provider === 'opencode',
    staleTime: 5 * 60_000,
  });
  return provider === 'opencode' ? (opencode.data?.models ?? []) : MODEL_SUGGESTIONS[provider];
}

function ModelDatalist({ id, provider }: { id: string; provider: AgentProvider }) {
  const models = useModelSuggestions(provider);
  return (
    <datalist id={id}>
      {models.map(model => (
        <option key={model} value={model} />
      ))}
    </datalist>
  );
}

export const AGENT_TEXT: Record<AgentProvider, { name: string; about: string }> = {
  claude: {
    name: 'Claude Code',
    about: 'CLI claude: поток событий, расход, браузер для задач с меткой',
  },
  codex: { name: 'Codex', about: 'CLI codex от OpenAI: поток событий и ходы, расход не сообщает' },
  opencode: {
    name: 'OpenCode',
    about: 'CLI opencode: любые провайдеры и бесплатные модели, поток событий и расход',
  },
  custom: { name: 'Свой CLI', about: 'Любая команда: промпт на stdin, ответ на stdout' },
};

// Модели по умолчанию при смене агента: у каждого свои имена
const DEFAULT_MODELS_BY_AGENT: Record<Exclude<AgentProvider, 'custom'>, ModelProfiles> = {
  claude: {
    task: { model: 'opus', effort: 'low' },
    simple: { model: 'sonnet', effort: 'medium' },
    hard: { model: 'opus', effort: 'high' },
    plan: { model: 'sonnet', effort: 'medium' },
    fix: { model: 'sonnet', effort: 'medium' },
    summary: { model: 'haiku', effort: 'low' },
  },
  codex: {
    task: { model: 'gpt-5-codex', effort: 'medium' },
    simple: { model: 'gpt-5-codex', effort: 'low' },
    hard: { model: 'gpt-5-codex', effort: 'high' },
    plan: { model: 'gpt-5-codex', effort: 'medium' },
    fix: { model: 'gpt-5-codex', effort: 'low' },
    summary: { model: 'gpt-5-codex', effort: 'low' },
  },
  // Бесплатная модель OpenCode: работает без своего провайдера, дальше человек выбирает из списка CLI
  opencode: {
    task: { model: 'opencode/big-pickle', effort: 'medium' },
    simple: { model: 'opencode/big-pickle', effort: 'medium' },
    hard: { model: 'opencode/big-pickle', effort: 'medium' },
    plan: { model: 'opencode/big-pickle', effort: 'medium' },
    fix: { model: 'opencode/big-pickle', effort: 'medium' },
    summary: { model: 'opencode/big-pickle', effort: 'medium' },
  },
};

// Модели по умолчанию для агента; у своего CLI их нет — остаются текущие
export function defaultModelsFor(provider: AgentProvider, current: ModelProfiles): ModelProfiles {
  return provider === 'custom' ? current : DEFAULT_MODELS_BY_AGENT[provider];
}

// Найден ли встроенный агент на этом компьютере; null — ещё проверяется. Свой CLI проверяется по команде
export function useAgentFound(): (provider: AgentProvider) => boolean | null {
  const environment = useEnvironment();
  return provider => {
    if (provider === 'custom') return true;
    const found = environment.data?.agents.find(agent => agent.provider === provider);
    return found === undefined ? null : found.version !== null;
  };
}

// Запускается ли команда своего агента: проверка после паузы в наборе, чтобы не запускать CLI на каждую букву
export function useCommandProbe(command: string): boolean | null {
  const trimmed = command.trim();
  const debounced = useDebounced(trimmed, 400);
  const probe = useQuery({
    queryKey: ['probe-agent', debounced],
    queryFn: () => call('app.probeAgent', { command: debounced }),
    enabled: debounced.length > 0,
    staleTime: 60_000,
  });
  if (!trimmed) return false;
  if (debounced !== trimmed || !probe.data) return null;
  return probe.data.version !== null;
}

export function probeText(found: boolean | null): string {
  if (found === null) return 'Проверяю…';
  return found ? 'Найдена на этом компьютере' : 'Не найдена: имя в PATH или полный путь';
}

// Имя агента в очереди и в метках: свой CLI зовётся своим именем или командой
export function agentTitle(agent: Pick<AgentSetup, 'provider' | 'custom'>): string {
  if (agent.provider !== 'custom') return AGENT_TEXT[agent.provider].name;
  return agent.custom?.name || agent.custom?.command || AGENT_TEXT.custom.name;
}

// Как свой CLI сообщает о лимите: без этого цикл узнаёт лимит по встроенным текстам Claude и Codex
// и по сессии, упавшей за секунды без единого действия
export function CustomLimitFields({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Pick<CustomAgent, 'limitPattern' | 'limitExitCodes'>;
  onChange: (change: Pick<CustomAgent, 'limitPattern' | 'limitExitCodes'>) => void;
}) {
  const [pattern, setPattern] = useState(value.limitPattern);
  const [codes, setCodes] = useState(value.limitExitCodes.join(' '));
  const patternValid = isValidPattern(pattern);
  const parsedCodes = codes
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(Number);
  const codesValid = parsedCodes.every(code => Number.isInteger(code) && code >= 1 && code <= 255);
  return (
    <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3">
      <Field
        label="Текст лимита"
        htmlFor={`${id}-limit-pattern`}
        hint="Регулярное выражение по последним строкам вывода и stderr, например rate limit|quota exceeded"
        error={patternValid ? null : 'Неверное регулярное выражение'}>
        <Input
          id={`${id}-limit-pattern`}
          className="font-mono text-[13px]"
          value={pattern}
          placeholder="quota exceeded"
          onChange={event => {
            setPattern(event.target.value);
            if (isValidPattern(event.target.value))
              onChange({ limitPattern: event.target.value, limitExitCodes: value.limitExitCodes });
          }}
        />
      </Field>
      <Field
        label="Коды выхода лимита"
        htmlFor={`${id}-limit-codes`}
        hint="Через пробел; пусто — код не учитывается"
        error={codesValid ? null : 'Коды — целые от 1 до 255'}>
        <Input
          id={`${id}-limit-codes`}
          className="font-mono text-[13px]"
          value={codes}
          placeholder="75"
          onChange={event => {
            setCodes(event.target.value);
            const next = event.target.value
              .split(/[\s,]+/)
              .filter(Boolean)
              .map(Number);
            if (next.every(code => Number.isInteger(code) && code >= 1 && code <= 255))
              onChange({ limitPattern: value.limitPattern, limitExitCodes: next.slice(0, 10) });
          }}
        />
      </Field>
    </div>
  );
}

// Свой CLI: выбор из библиотеки приложения или команда вручную; общий для основного и запасных агентов
function CustomAgentFields({
  custom,
  onChange,
}: {
  custom: CustomAgent;
  onChange: (custom: CustomAgent) => void;
}) {
  const id = useId();
  const presets = useSettings().data?.customAgents ?? [];
  const found = useCommandProbe(custom.command);
  const chosen = presets.find(
    preset => preset.command === custom.command && preset.args.join(' ') === custom.args.join(' '),
  );
  return (
    <div className="flex flex-col gap-3">
      {presets.length > 0 ? (
        <Field
          label="Из библиотеки"
          htmlFor={`${id}-preset`}
          hint="Свои агенты из настроек приложения: имя, команда и аргументы скопируются в проект">
          <Select
            id={`${id}-preset`}
            className="max-w-[320px]"
            value={chosen?.id ?? ''}
            onChange={event => {
              const preset = presets.find(item => item.id === event.target.value);
              if (preset)
                onChange({
                  name: preset.name,
                  command: preset.command,
                  args: preset.args,
                  limitPattern: preset.limitPattern,
                  limitExitCodes: preset.limitExitCodes,
                });
            }}>
            <option value="">Вручную</option>
            {presets.map(preset => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <p className="text-[12.5px] text-text-3">
          Часто нужный CLI можно сохранить в библиотеку: Настройки приложения → Свои агенты. Тогда
          он выбирается здесь одним списком.
        </p>
      )}
      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-3">
        <Field label="Имя" htmlFor={`${id}-name`} hint="В журнале и уведомлениях">
          <Input
            id={`${id}-name`}
            value={custom.name ?? ''}
            placeholder="Aider"
            onChange={event =>
              onChange({ ...custom, name: event.target.value.trim() ? event.target.value : null })
            }
          />
        </Field>
        <Field
          label="Команда"
          htmlFor={`${id}-command`}
          hint={found === false && custom.command.trim() ? undefined : probeText(found)}
          error={found === false && custom.command.trim() ? probeText(false) : null}>
          <Input
            id={`${id}-command`}
            className="font-mono text-[13px]"
            value={custom.command}
            placeholder="aider"
            onChange={event => onChange({ ...custom, command: event.target.value })}
          />
        </Field>
        <Field
          label="Аргументы"
          htmlFor={`${id}-args`}
          hint="Через пробел; подстановки {model}, {effort}, {cwd}. Промпт придёт на stdin">
          <Input
            id={`${id}-args`}
            className="font-mono text-[13px]"
            value={custom.args.join(' ')}
            placeholder="--model {model} --yes"
            onChange={event =>
              onChange({ ...custom, args: event.target.value.split(/\s+/).filter(Boolean) })
            }
          />
        </Field>
      </div>
      <CustomLimitFields
        // Выбор из библиотеки меняет значения целиком: поля начинаются заново с ними
        key={chosen?.id ?? 'manual'}
        id={id}
        value={custom}
        onChange={change => onChange({ ...custom, ...change })}
      />
    </div>
  );
}

const NEW_CUSTOM_AGENT: CustomAgent = {
  name: null,
  command: '',
  args: ['{model}'],
  limitPattern: '',
  limitExitCodes: [],
};

// Запасной агент на месте основного и наоборот: каждый уносит свои модели, команду и аргументы
function swapWithPrimary(config: ProjectConfig, index: number): ProjectConfig {
  const fallback = config.agent.fallbacks[index];
  if (!fallback) return config;
  const primary = primaryAgent(config);
  return {
    ...config,
    models: fallback.models,
    docs: { ...config.docs, files: withAgentDocs(config.docs.files, fallback.provider) },
    agent: {
      ...config.agent,
      provider: fallback.provider,
      custom: fallback.custom ?? config.agent.custom,
      extraArgs: fallback.extraArgs,
      fallbacks: config.agent.fallbacks.map((item, position) =>
        position === index
          ? { ...primary, custom: primary.provider === 'custom' ? primary.custom : null }
          : item,
      ),
    },
  };
}

// Встроенный CLI в очереди один раз; своих CLI с разными командами может быть несколько
function providerTaken(config: ProjectConfig, provider: AgentProvider, except: number): boolean {
  if (provider === 'custom') return false;
  return (
    provider === config.agent.provider ||
    config.agent.fallbacks.some(
      (item, position) => position !== except && item.provider === provider,
    )
  );
}

function freshFallback(provider: AgentProvider, current: ModelProfiles): FallbackAgent {
  return {
    provider,
    custom: provider === 'custom' ? NEW_CUSTOM_AGENT : null,
    models: defaultModelsFor(provider, current),
    extraArgs: [],
  };
}

// Очередь запасных агентов: при лимите сессия сразу переходит к следующему агенту без лимита, а не ждёт сброса
function FallbackQueue({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const fallbacks = config.agent.fallbacks;
  const found = useAgentFound();
  const setFallbacks = (change: (fallbacks: FallbackAgent[]) => FallbackAgent[]): void =>
    patch(current => ({
      ...current,
      agent: { ...current.agent, fallbacks: change(current.agent.fallbacks) },
    }));
  const update = (index: number, next: FallbackAgent): void =>
    setFallbacks(items => items.map((item, position) => (position === index ? next : item)));
  const move = (index: number, by: number): void =>
    setFallbacks(items => {
      const target = index + by;
      const moved = items[index];
      const other = items[target];
      if (!moved || !other) return items;
      return items.map((item, position) =>
        position === index ? other : position === target ? moved : item,
      );
    });
  const add = (): void => {
    // Новым запасным становится свободный агент, который есть на этом компьютере
    const provider =
      AGENT_PROVIDERS.find(
        option => !providerTaken(config, option, -1) && found(option) !== false,
      ) ?? 'custom';
    setFallbacks(items => [...items, freshFallback(provider, config.models)]);
  };
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13.5px] font-medium">Запасные агенты при лимите</p>
        <p className="text-[12.5px] text-text-3">
          Кончилась подписка — сессия продолжается следующим агентом очереди с моделью того же
          профиля, пока лимит не сбросится
        </p>
      </div>
      {fallbacks.map((fallback, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
          <div className="flex items-center gap-3">
            <span className="w-24 text-[13px] font-medium text-text-2">Запасной {index + 1}</span>
            <Select
              aria-label={`Запасной агент ${index + 1}`}
              className="max-w-[200px]"
              value={fallback.provider}
              onChange={event => {
                const provider = AGENT_PROVIDERS.find(option => option === event.target.value);
                if (provider) update(index, freshFallback(provider, fallback.models));
              }}>
              {AGENT_PROVIDERS.filter(
                provider =>
                  provider === fallback.provider || !providerTaken(config, provider, index),
              ).map(provider => (
                <option
                  key={provider}
                  value={provider}
                  disabled={provider !== fallback.provider && found(provider) === false}>
                  {AGENT_TEXT[provider].name}
                  {found(provider) === false ? ' — не найден' : ''}
                </option>
              ))}
            </Select>
            <div className="ml-auto flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => patch(current => swapWithPrimary(current, index))}>
                Сделать основным
              </Button>
              <IconButton
                icon={ArrowUp}
                label="Раньше в очереди"
                disabled={index === 0}
                onClick={() => move(index, -1)}
              />
              <IconButton
                icon={ArrowDown}
                label="Позже в очереди"
                disabled={index === fallbacks.length - 1}
                onClick={() => move(index, 1)}
              />
              <IconButton
                icon={Trash2}
                label={`Убрать запасного ${index + 1}`}
                className="hover:text-fail"
                onClick={() =>
                  setFallbacks(items => items.filter((_, position) => position !== index))
                }
              />
            </div>
          </div>
          {found(fallback.provider) === false ? (
            <p className="text-[12.5px] text-fail">
              {AGENT_TEXT[fallback.provider].name} не найден на этом компьютере: на лимите очередь
              его не сможет запустить, и цикл не стартует. Укажи путь в настройках приложения или
              выбери другого агента.
            </p>
          ) : null}
          {fallback.provider === 'custom' ? (
            <CustomAgentFields
              custom={fallback.custom ?? NEW_CUSTOM_AGENT}
              onChange={custom => update(index, { ...fallback, custom })}
            />
          ) : null}
          <ModelRows
            provider={fallback.provider}
            models={fallback.models}
            onChange={models => update(index, { ...fallback, models })}
            compact
          />
          <Field
            label="Дополнительные аргументы"
            hint="Через пробел, только этому агенту: флаги одного CLI другой не поймёт">
            <Input
              aria-label={`Аргументы запасного ${index + 1}`}
              className="font-mono text-[13px]"
              value={fallback.extraArgs.join(' ')}
              onChange={event =>
                update(index, {
                  ...fallback,
                  extraArgs: event.target.value.split(/\s+/).filter(Boolean),
                })
              }
            />
          </Field>
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} className="self-start" onClick={add}>
        Добавить запасного агента
      </Button>
      {fallbacks.length > 0 ? (
        <Field
          label="Возврат к агенту после лимита"
          hint="Что делать с агентом, который упёрся в лимит, пока работу ведёт следующий">
          <Select
            aria-label="Возврат к агенту после лимита"
            className="max-w-[420px]"
            value={config.loop.limitReturn}
            onChange={event => {
              const mode = LIMIT_RETURN_MODES.find(option => option === event.target.value);
              if (mode)
                patch(current => ({ ...current, loop: { ...current.loop, limitReturn: mode } }));
            }}>
            <option value="probe">Пробовать снова каждые {config.loop.limitProbeMin} мин</option>
            <option value="stay">Не возвращаться до конца запуска</option>
          </Select>
        </Field>
      ) : null}
    </div>
  );
}

export function AgentPicker({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const found = useAgentFound();
  // Агент, уже стоящий в очереди запасных, меняется местами с основным и уносит свои модели
  const choose = (provider: AgentProvider): void =>
    patch(current => {
      if (current.agent.provider === provider) return current;
      const queued =
        provider === 'custom'
          ? -1
          : current.agent.fallbacks.findIndex(item => item.provider === provider);
      if (queued >= 0) return swapWithPrimary(current, queued);
      return {
        ...current,
        models: defaultModelsFor(provider, current.models),
        docs: { ...current.docs, files: withAgentDocs(current.docs.files, provider) },
        agent: {
          ...current.agent,
          provider,
          custom:
            provider === 'custom'
              ? (current.agent.custom ?? NEW_CUSTOM_AGENT)
              : current.agent.custom,
        },
      };
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Агент">
        {AGENT_PROVIDERS.map(provider => {
          const missing = found(provider) === false;
          return (
            <button
              key={provider}
              type="button"
              role="radio"
              aria-checked={config.agent.provider === provider}
              disabled={missing && config.agent.provider !== provider}
              onClick={() => choose(provider)}
              className="flex flex-col gap-1 rounded-lg border border-line bg-raised px-4 py-3 text-left transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line aria-checked:border-ink aria-checked:bg-ink-soft">
              <span className="text-[13.5px] font-semibold">{AGENT_TEXT[provider].name}</span>
              <span
                className={
                  missing
                    ? 'text-[12px] leading-snug text-fail'
                    : 'text-[12px] leading-snug text-text-3'
                }>
                {missing
                  ? 'Не найден на этом компьютере — путь к CLI в настройках приложения'
                  : AGENT_TEXT[provider].about}
              </span>
            </button>
          );
        })}
      </div>
      {config.agent.provider === 'custom' ? (
        <CustomAgentFields
          custom={config.agent.custom ?? NEW_CUSTOM_AGENT}
          onChange={custom =>
            patch(current => ({ ...current, agent: { ...current.agent, custom } }))
          }
        />
      ) : null}
      <FallbackQueue config={config} patch={patch} />
    </div>
  );
}

export const EFFORT_TEXT: Record<Effort, string> = {
  low: 'низкое',
  medium: 'среднее',
  high: 'высокое',
  xhigh: 'очень высокое',
  max: 'максимальное',
};

function isEffort(value: string): value is Effort {
  return EFFORTS.some(effort => effort === value);
}

function isProfile(value: string): value is ModelProfileKey {
  return MODEL_PROFILE_KEYS.some(key => key === value);
}

const CHECK_KINDS: { kind: CheckKind; label: string }[] = [
  { kind: 'command', label: 'Команда' },
  { kind: 'ratchet', label: 'Планка ошибок' },
  { kind: 'progressive', label: 'По изменённым файлам' },
];

function isCheckKind(value: string): value is CheckKind {
  return CHECK_KINDS.some(option => option.kind === value);
}

// rootDir — папка проекта: с ней у идеи и целей появляется «Сгенерировать с ИИ»
export function GeneralEditor({
  config,
  patch,
  rootDir,
}: {
  config: ProjectConfig;
  patch: Patch;
  rootDir?: string;
}) {
  const id = useId();
  const target = rootDir ? { rootDir, config } : null;
  return (
    <div className="flex flex-col gap-5">
      <Field label="Название" htmlFor={`${id}-name`}>
        <Input
          id={`${id}-name`}
          value={config.name}
          onChange={event => patch(current => ({ ...current, name: event.target.value }))}
        />
      </Field>
      <Field
        label="Идея проекта"
        htmlFor={`${id}-idea`}
        action={
          target ? (
            <AiFieldButton
              field="idea"
              target={target}
              config={config}
              value={config.idea}
              onApply={idea => patch(current => ({ ...current, idea }))}
            />
          ) : null
        }
        hint="Что строим и для кого. Попадает в промпт как {{idea}}: агент опирается на это при планировании.">
        <Textarea
          id={`${id}-idea`}
          rows={5}
          value={config.idea}
          onChange={event => patch(current => ({ ...current, idea: event.target.value }))}
        />
      </Field>
      <Field
        label="Цели и планка качества"
        htmlFor={`${id}-goals`}
        action={
          target ? (
            <AiFieldButton
              field="goals"
              target={target}
              config={config}
              value={config.goals}
              onApply={goals => patch(current => ({ ...current, goals }))}
            />
          ) : null
        }
        hint="Куда двигаемся и что считается готовым. Подстановка {{goals}}.">
        <Textarea
          id={`${id}-goals`}
          rows={5}
          value={config.goals}
          onChange={event => patch(current => ({ ...current, goals: event.target.value }))}
        />
      </Field>
      <Field
        label="Рабочая папка агента"
        htmlFor={`${id}-work`}
        hint="Где запускается сессия; остальные репозитории подключаются к ней.">
        <Select
          id={`${id}-work`}
          value={config.workDir}
          onChange={event => patch(current => ({ ...current, workDir: event.target.value }))}>
          {[...new Set(['.', ...config.repos.map(repo => repo.path)])].map(path => (
            <option key={path} value={path}>
              {path === '.' ? 'корень проекта' : path}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

function blankCheck(kind: CheckKind, name: string): Check {
  switch (kind) {
    case 'command':
      return { kind, name, command: '' };
    case 'ratchet':
      return { kind, name, command: '', countPattern: 'error TS' };
    case 'progressive':
      return {
        kind,
        name,
        fullCommand: 'npx eslint . --max-warnings 0',
        changedCommand: 'npx eslint --max-warnings 0',
        globs: ['*.ts', '*.tsx'],
      };
  }
}

export function ReposEditor({
  config,
  patch,
  rootDir,
}: {
  config: ProjectConfig;
  patch: Patch;
  rootDir: string;
}) {
  const updateRepo = (index: number, change: (repo: RepoConfig) => RepoConfig): void =>
    patch(current => ({
      ...current,
      repos: current.repos.map((repo, i) => (i === index ? change(repo) : repo)),
    }));

  const addRepo = async (): Promise<void> => {
    const folder = await call('app.pickFolder', { title: 'Папка репозитория внутри проекта' });
    if (!folder) return;
    const inspection = await call('projects.inspectFolder', { path: folder });
    const detected = inspection.repos[0];
    const path = folder.startsWith(`${rootDir}/`)
      ? folder.slice(rootDir.length + 1)
      : folder === rootDir
        ? '.'
        : null;
    if (!path) return;
    patch(current => ({
      ...current,
      repos: [
        ...current.repos,
        {
          name: detected?.name ?? path.split('/').at(-1) ?? path,
          path,
          kind: detected?.suggestedKind ?? 'app',
          checks: detected?.suggestedChecks ?? [],
          ...(detected?.suggestedRebuild ? { rebuildCommand: detected.suggestedRebuild } : {}),
        },
      ],
    }));
  };

  return (
    <div className="flex flex-col gap-4">
      {config.repos.map((repo, index) => (
        <RepoCard
          key={`${repo.path}-${index}`}
          repo={repo}
          canRemove={config.repos.length > 1}
          onChange={change => updateRepo(index, change)}
          onRemove={() =>
            patch(current => ({ ...current, repos: current.repos.filter((_, i) => i !== index) }))
          }
        />
      ))}
      <Button icon={FolderPlus} className="self-start" onClick={() => void addRepo()}>
        Добавить репозиторий
      </Button>
    </div>
  );
}

function RepoCard({
  repo,
  canRemove,
  onChange,
  onRemove,
}: {
  repo: RepoConfig;
  canRemove: boolean;
  onChange: (change: (repo: RepoConfig) => RepoConfig) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const updateCheck = (index: number, check: Check): void =>
    onChange(current => ({
      ...current,
      checks: current.checks.map((item, i) => (i === index ? check : item)),
    }));
  return (
    <fieldset className="rounded-lg border border-line bg-raised p-4 shadow-card">
      <legend className="sr-only">Репозиторий {repo.name}</legend>
      <div className="grid grid-cols-[1fr_1.4fr_auto_auto] items-end gap-3">
        <Field label="Имя" htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            value={repo.name}
            onChange={event => onChange(current => ({ ...current, name: event.target.value }))}
          />
        </Field>
        <Field label="Путь от корня" htmlFor={`${id}-path`}>
          <Input
            id={`${id}-path`}
            className="font-mono text-[13px]"
            value={repo.path}
            onChange={event => onChange(current => ({ ...current, path: event.target.value }))}
          />
        </Field>
        <Field label="Роль" htmlFor={`${id}-kind`}>
          <Select
            id={`${id}-kind`}
            value={repo.kind}
            onChange={event =>
              onChange(current => ({
                ...current,
                kind: event.target.value === 'lib' ? 'lib' : 'app',
              }))
            }>
            <option value="app">приложение</option>
            <option value="lib">библиотека</option>
          </Select>
        </Field>
        <IconButton
          icon={Trash2}
          label={`Убрать ${repo.name}`}
          disabled={!canRemove}
          className="mb-0.5 hover:text-fail"
          onClick={onRemove}
        />
      </div>
      {repo.kind === 'lib' ? (
        <div className="mt-3">
          <Field
            label="Пересборка после отката"
            htmlFor={`${id}-rebuild`}
            hint="Сборка библиотеки не в git: после отката её пересобирают, чтобы потребители не видели откатенные типы.">
            <Input
              id={`${id}-rebuild`}
              className="font-mono text-[13px]"
              value={repo.rebuildCommand ?? ''}
              placeholder="npm run -s build"
              onChange={event =>
                onChange(current => ({ ...current, rebuildCommand: event.target.value }))
              }
            />
          </Field>
        </div>
      ) : null}
      <div className="mt-4">
        <p className="mb-2 text-[13px] font-medium">Проверки после итерации</p>
        {repo.checks.length === 0 ? (
          <p className="mb-2 text-[12.5px] text-text-3">
            Без проверок цикл примет любой коммит в этом репозитории.
          </p>
        ) : null}
        <ol className="flex flex-col gap-2">
          {repo.checks.map((check, index) => (
            <li key={index}>
              <CheckRow
                check={check}
                onChange={next => updateCheck(index, next)}
                onRemove={() =>
                  onChange(current => ({
                    ...current,
                    checks: current.checks.filter((_, i) => i !== index),
                  }))
                }
              />
            </li>
          ))}
        </ol>
        <Button
          size="sm"
          variant="ghost"
          icon={Plus}
          className="mt-2"
          onClick={() =>
            onChange(current => ({
              ...current,
              checks: [
                ...current.checks,
                blankCheck('command', `проверка ${current.checks.length + 1}`),
              ],
            }))
          }>
          Добавить проверку
        </Button>
      </div>
    </fieldset>
  );
}

function CheckRow({
  check,
  onChange,
  onRemove,
}: {
  check: Check;
  onChange: (check: Check) => void;
  onRemove: () => void;
}) {
  return (
    <div className="grid grid-cols-[150px_120px_minmax(0,1fr)_auto] items-start gap-2 rounded-md bg-sunken p-2">
      <Select
        aria-label="Вид проверки"
        value={check.kind}
        onChange={event => {
          if (isCheckKind(event.target.value)) onChange(blankCheck(event.target.value, check.name));
        }}>
        {CHECK_KINDS.map(option => (
          <option key={option.kind} value={option.kind}>
            {option.label}
          </option>
        ))}
      </Select>
      <Input
        aria-label="Название проверки"
        value={check.name}
        onChange={event => onChange({ ...check, name: event.target.value })}
      />
      <div className="flex min-w-0 flex-col gap-2">
        {check.kind === 'command' ? (
          <Input
            aria-label="Команда"
            className="font-mono text-[12.5px]"
            placeholder="npx tsc --noEmit"
            value={check.command}
            onChange={event => onChange({ ...check, command: event.target.value })}
          />
        ) : null}
        {check.kind === 'ratchet' ? (
          <>
            <Input
              aria-label="Команда"
              className="font-mono text-[12.5px]"
              value={check.command}
              onChange={event => onChange({ ...check, command: event.target.value })}
            />
            <Input
              aria-label="Шаблон ошибки"
              className="font-mono text-[12.5px]"
              value={check.countPattern}
              onChange={event => onChange({ ...check, countPattern: event.target.value })}
            />
            <p className="text-[12px] text-text-3">
              Число совпадений шаблона в выводе не должно расти; после удачной итерации планка
              опускается.
            </p>
          </>
        ) : null}
        {check.kind === 'progressive' ? (
          <>
            <Input
              aria-label="Команда целиком"
              className="font-mono text-[12.5px]"
              value={check.fullCommand}
              onChange={event => onChange({ ...check, fullCommand: event.target.value })}
            />
            <Input
              aria-label="Команда для файлов"
              className="font-mono text-[12.5px]"
              value={check.changedCommand}
              onChange={event => onChange({ ...check, changedCommand: event.target.value })}
            />
            <Input
              aria-label="Маски файлов"
              className="font-mono text-[12.5px]"
              value={check.globs.join(' ')}
              onChange={event =>
                onChange({ ...check, globs: event.target.value.split(/\s+/).filter(Boolean) })
              }
            />
            <p className="text-[12px] text-text-3">
              Пока полная команда красная, проверяются только файлы итерации по маскам; став
              зелёной, она проверяется целиком.
            </p>
          </>
        ) : null}
      </div>
      <IconButton
        icon={Trash2}
        label="Убрать проверку"
        className="hover:text-fail"
        onClick={onRemove}
      />
    </div>
  );
}

// У Codex нет усилия выше high: лишние уровни он свёл бы к high, поэтому их нет и в списке.
// У OpenCode усилия нет: уровень рассуждений — вариант в имени модели (провайдер/модель#high)
const EFFORTS_BY_AGENT: Record<AgentProvider, readonly Effort[]> = {
  claude: EFFORTS,
  codex: ['low', 'medium', 'high'],
  opencode: [],
  custom: EFFORTS,
};

// Вместо усилия у агента без него (OpenCode): уровень рассуждений задаётся вариантом модели
function NoEffortNote() {
  return (
    <span
      className="text-[12px] leading-snug text-text-3"
      title="Уровень рассуждений — вариант в имени модели: провайдер/модель#high">
      усилие — в имени: #high
    </span>
  );
}

// Модели по профилям одного агента: основного или запасного
function ModelRows({
  provider,
  models,
  onChange,
  compact = false,
}: {
  provider: AgentProvider;
  models: ModelProfiles;
  onChange: (models: ModelProfiles) => void;
  compact?: boolean;
}) {
  const id = useId();
  const set = (key: ModelProfileKey, profile: ModelProfile): void =>
    onChange({ ...models, [key]: profile });
  return (
    <div className={compact ? 'flex flex-col gap-1.5' : 'flex flex-col gap-3'}>
      <ModelDatalist id={`${id}-models`} provider={provider} />
      {MODEL_PROFILE_KEYS.map(key => {
        const efforts = EFFORTS_BY_AGENT[provider].includes(models[key].effort)
          ? EFFORTS_BY_AGENT[provider]
          : [...EFFORTS_BY_AGENT[provider], models[key].effort];
        return (
          <div
            key={key}
            className={
              compact
                ? 'grid grid-cols-[minmax(0,1fr)_200px_170px] items-center gap-3'
                : 'grid grid-cols-[minmax(0,1fr)_200px_170px] items-center gap-3 rounded-lg border border-line bg-raised px-4 py-3'
            }>
            <div>
              <p className={compact ? 'text-[13px] text-text-2' : 'text-[13.5px] font-medium'}>
                {PROFILE_TEXT[key].name}
              </p>
              {compact ? null : (
                <p className="text-[12.5px] text-text-3">{PROFILE_TEXT[key].about}</p>
              )}
            </div>
            <Input
              aria-label={`Модель: ${PROFILE_TEXT[key].name}`}
              list={`${id}-models`}
              className="font-mono text-[13px]"
              value={models[key].model}
              onChange={event => set(key, { ...models[key], model: event.target.value })}
            />
            {EFFORTS_BY_AGENT[provider].length > 0 ? (
              <Select
                aria-label={`Усилие: ${PROFILE_TEXT[key].name}`}
                value={models[key].effort}
                onChange={event => {
                  const effort = event.target.value;
                  if (isEffort(effort)) set(key, { ...models[key], effort });
                }}>
                {efforts.map(effort => (
                  <option key={effort} value={effort}>
                    {EFFORT_TEXT[effort]}
                  </option>
                ))}
              </Select>
            ) : (
              <NoEffortNote />
            )}
          </div>
        );
      })}
    </div>
  );
}

// Модели основного агента; у запасных свои — в очереди на шаге агента
export function ModelsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  return (
    <ModelRows
      provider={config.agent.provider}
      models={config.models}
      onChange={models => patch(current => ({ ...current, models }))}
    />
  );
}

// Метка: профиль для всей очереди и, точечно, своя модель у любого агента очереди. Пустое поле — модель профиля этого агента
export function TagRulesEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const chain = agentChain(config);
  const update = (index: number, rule: TagRule): void =>
    patch(current => ({
      ...current,
      tagRules: current.tagRules.map((item, i) => (i === index ? rule : item)),
    }));
  const setModel = (
    index: number,
    rule: TagRule,
    agent: AgentSetup,
    change: { model?: string; effort?: Effort },
  ): void => {
    const key = agentKey(agent);
    const current = rule.models.find(item => item.agent === key);
    const base = sessionProfile(agent, rule);
    const model = change.model ?? current?.model ?? '';
    const effort = change.effort ?? current?.effort ?? base.effort;
    const others = rule.models.filter(item => item.agent !== key);
    update(index, {
      ...rule,
      models: model.trim() ? [...others, { agent: key, model, effort }] : others,
    });
  };
  return (
    <div className="flex flex-col gap-2">
      {config.tagRules.map((rule, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-line bg-raised px-4 py-3">
          <div className="grid grid-cols-[160px_minmax(0,1fr)_auto_auto] items-center gap-3">
            <Input
              aria-label="Метка"
              className="font-mono text-[13px]"
              value={rule.tag}
              onChange={event =>
                update(index, { ...rule, tag: event.target.value.replace(/[[\]\s]/g, '') })
              }
            />
            <Select
              aria-label="Профиль модели"
              value={rule.profile ?? ''}
              onChange={event => {
                const value = event.target.value;
                update(
                  index,
                  isProfile(value)
                    ? { ...rule, profile: value }
                    : { tag: rule.tag, models: rule.models, chrome: rule.chrome },
                );
              }}>
              <option value="">профиль задачи не меняется</option>
              {MODEL_PROFILE_KEYS.map(key => (
                <option key={key} value={key}>
                  профиль «{PROFILE_TEXT[key].name}»
                </option>
              ))}
            </Select>
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--ink)]"
                checked={rule.chrome}
                onChange={event => update(index, { ...rule, chrome: event.target.checked })}
              />
              браузер{chain.every(agent => agent.provider === 'claude') ? '' : ' (только у Claude)'}
            </label>
            <IconButton
              icon={Trash2}
              label={`Убрать метку ${rule.tag}`}
              className="hover:text-fail"
              onClick={() =>
                patch(current => ({
                  ...current,
                  tagRules: current.tagRules.filter((_, i) => i !== index),
                }))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5 border-t border-line pt-3">
            <p className="text-[12.5px] text-text-3">
              Модель по агентам очереди. Пусто — агент берёт модель профиля «
              {PROFILE_TEXT[rule.profile ?? 'task'].name}» из своих настроек
            </p>
            {chain.map((agent, position) => {
              const own = rule.models.find(item => item.agent === agentKey(agent));
              const base = sessionProfile(agent, rule);
              const efforts = EFFORTS_BY_AGENT[agent.provider];
              return (
                <div
                  key={position}
                  className="grid grid-cols-[minmax(0,1fr)_200px_170px] items-center gap-3">
                  <p className="truncate text-[13px] text-text-2">
                    {agentTitle(agent)}
                    <span className="text-text-3">
                      {position === 0 ? ' · основной' : ` · запасной ${position}`}
                    </span>
                  </p>
                  <Input
                    aria-label={`Модель метки ${rule.tag}: ${agentTitle(agent)}`}
                    list={`${id}-models-${agent.provider}`}
                    className="font-mono text-[13px]"
                    value={own?.model ?? ''}
                    placeholder={base.model}
                    onChange={event => setModel(index, rule, agent, { model: event.target.value })}
                  />
                  {efforts.length > 0 ? (
                    <Select
                      aria-label={`Усилие метки ${rule.tag}: ${agentTitle(agent)}`}
                      value={own?.effort ?? base.effort}
                      disabled={!own}
                      onChange={event => {
                        const effort = event.target.value;
                        if (isEffort(effort)) setModel(index, rule, agent, { effort });
                      }}>
                      {(efforts.includes(own?.effort ?? base.effort)
                        ? efforts
                        : [...efforts, own?.effort ?? base.effort]
                      ).map(effort => (
                        <option key={effort} value={effort}>
                          {EFFORT_TEXT[effort]}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <NoEffortNote />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {AGENT_PROVIDERS.map(provider => (
        <ModelDatalist key={provider} id={`${id}-models-${provider}`} provider={provider} />
      ))}
      <Button
        size="sm"
        variant="ghost"
        icon={Plus}
        className="self-start"
        onClick={() =>
          patch(current => ({
            ...current,
            tagRules: [...current.tagRules, { tag: 'метка', models: [], chrome: false }],
          }))
        }>
        Добавить метку
      </Button>
    </div>
  );
}

// Модель профиля метки у агента: на неё агент работает, пока своя модель метки не задана
function sessionProfile(agent: AgentSetup, rule: TagRule): ModelProfile {
  return agent.models[rule.profile ?? 'task'];
}

type NumericLoopSetting = {
  [K in keyof LoopSettings]: LoopSettings[K] extends number ? K : never;
}[keyof LoopSettings];

const NUMBER_FIELDS: { key: NumericLoopSetting; label: string; hint: string; unit: string }[] = [
  {
    key: 'iterationTimeoutMin',
    label: 'Таймаут сессии',
    hint: 'Сессия дольше этого прерывается',
    unit: 'мин',
  },
  {
    key: 'maxConsecutiveFails',
    label: 'Неудач подряд до остановки',
    hint: 'Откаты и пустые итерации',
    unit: 'шт',
  },
  {
    key: 'fixAttempts',
    label: 'Попыток починки',
    hint: 'Коротких сессий после красной проверки',
    unit: 'шт',
  },
  {
    key: 'idlePauseMin',
    label: 'Пауза после пустой итерации',
    hint: 'Обычно лимит или ошибка запуска',
    unit: 'мин',
  },
  {
    key: 'failPauseSec',
    label: 'Пауза после отката',
    hint: 'Перед следующей попыткой',
    unit: 'сек',
  },
  {
    key: 'limitProbeMin',
    label: 'Проверка лимита',
    hint: 'Как часто спрашивать модель, сброшен ли лимит',
    unit: 'мин',
  },
  {
    key: 'autoCompactTokens',
    label: 'Сжатие контекста',
    hint: 'Окно, после которого CLI сжимает разговор',
    unit: 'токенов',
  },
  {
    key: 'maxIterationsPerRun',
    label: 'Лимит итераций запуска',
    hint: 'Дойдя до него, цикл остановится сам; 0 — без лимита',
    unit: 'шт',
  },
  {
    key: 'maxCostPerRunUsd',
    label: 'Лимит расхода запуска',
    hint: 'Сумма по отчётам CLI; 0 — без лимита',
    unit: '$',
  },
  {
    key: 'maxSessionCostUsd',
    label: 'Потолок одной сессии',
    hint: 'Claude Code останавливает сессию сам; 0 — без потолка',
    unit: '$',
  },
  {
    key: 'costAlertFactor',
    label: 'Дорогая итерация',
    hint: 'Во сколько раз дороже обычной, чтобы предупредить; 0 — не следить',
    unit: '×',
  },
  {
    key: 'durationAlertFactor',
    label: 'Долгая итерация',
    hint: 'Во сколько раз дольше обычной, чтобы предупредить; 0 — не следить',
    unit: '×',
  },
  {
    key: 'silenceAlertMin',
    label: 'Агент молчит',
    hint: 'Без событий столько минут — запись в журнал и уведомление; 0 — не следить',
    unit: 'мин',
  },
  {
    key: 'maxTaskRollbacks',
    label: 'Откатов задачи до блокировки',
    hint: 'Задача блокируется, цикл берёт следующую; 0 — решает агент',
    unit: 'шт',
  },
];

const WEEK_DAYS = [
  { day: 1, label: 'Пн' },
  { day: 2, label: 'Вт' },
  { day: 3, label: 'Ср' },
  { day: 4, label: 'Чт' },
  { day: 5, label: 'Пт' },
  { day: 6, label: 'Сб' },
  { day: 0, label: 'Вс' },
];

type NumberFieldSpec = (typeof NUMBER_FIELDS)[number];

const BASIC_LIMITS: NumericLoopSetting[] = [
  'maxIterationsPerRun',
  'maxCostPerRunUsd',
  'maxSessionCostUsd',
];

function NumberFields({
  config,
  patch,
  fields,
}: {
  config: ProjectConfig;
  patch: Patch;
  fields: NumberFieldSpec[];
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-x-8 gap-y-7">
      {fields.map(field => (
        <Field key={field.key} label={field.label} hint={field.hint} htmlFor={`${id}-${field.key}`}>
          <div className="flex items-center gap-2">
            <Input
              id={`${id}-${field.key}`}
              type="number"
              min={0}
              step={
                field.key === 'maxCostPerRunUsd' ||
                field.key === 'maxSessionCostUsd' ||
                field.key === 'costAlertFactor' ||
                field.key === 'durationAlertFactor'
                  ? 0.5
                  : 1
              }
              className="font-mono tabular"
              value={config.loop[field.key]}
              onChange={event =>
                patch(current => ({
                  ...current,
                  loop: { ...current.loop, [field.key]: Number(event.target.value) },
                }))
              }
            />
            <span className="w-16 shrink-0 text-[12.5px] text-text-3">{field.unit}</span>
          </div>
        </Field>
      ))}
    </div>
  );
}

// Основное о работе цикла: сколько ему можно потратить и когда работать
export function LimitsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const set = <K extends keyof LoopSettings>(key: K, value: LoopSettings[K]): void =>
    patch(current => ({ ...current, loop: { ...current.loop, [key]: value } }));
  return (
    <div className="flex flex-col gap-6">
      <NumberFields
        config={config}
        patch={patch}
        fields={NUMBER_FIELDS.filter(field => BASIC_LIMITS.includes(field.key))}
      />
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-schedule`}
          checked={config.loop.schedule.enabled}
          onChange={value => set('schedule', { ...config.loop.schedule, enabled: value })}
          label="Работать по расписанию"
          description="Вне окна цикл ждёт его начала. Окно может переходить через полночь"
        />
        {config.loop.schedule.enabled ? (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              с
              <Input
                type="time"
                className="w-28 font-mono"
                value={config.loop.schedule.from}
                onChange={event =>
                  set('schedule', { ...config.loop.schedule, from: event.target.value })
                }
              />
            </label>
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              до
              <Input
                type="time"
                className="w-28 font-mono"
                value={config.loop.schedule.to}
                onChange={event =>
                  set('schedule', { ...config.loop.schedule, to: event.target.value })
                }
              />
            </label>
            <div className="flex gap-1" role="group" aria-label="Дни недели">
              {WEEK_DAYS.map(({ day, label }) => {
                const on = config.loop.schedule.days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    // Последний день не снимается: окно без дней никогда не откроется
                    disabled={on && config.loop.schedule.days.length === 1}
                    onClick={() =>
                      set('schedule', {
                        ...config.loop.schedule,
                        days: on
                          ? config.loop.schedule.days.filter(item => item !== day)
                          : [...config.loop.schedule.days, day],
                      })
                    }
                    className="size-8 rounded-md border border-line text-[12.5px] text-text-2 transition-colors aria-pressed:border-ink aria-pressed:bg-ink-soft aria-pressed:text-ink">
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-battery`}
          checked={config.loop.pauseOnBattery}
          onChange={value => set('pauseOnBattery', value)}
          label="Ждать зарядки"
          description="От батареи новая итерация не начинается; текущая доработает"
        />
      </div>
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-limit`}
          checked={config.loop.stopOnLimit}
          onChange={value => set('stopOnLimit', value)}
          label="Останавливаться при лимите подписки"
          description={
            config.agent.fallbacks.length > 0
              ? 'Когда лимит кончится у всех агентов очереди, цикл завершит запуск, а не будет ждать сброса. Незакоммиченные правки останутся в рабочих папках'
              : 'Цикл завершит запуск, а не будет ждать сброса. Незакоммиченные правки останутся в рабочих папках: при следующем запуске их можно довести или убрать в stash'
          }
        />
      </div>
    </div>
  );
}

const DOCS_FILE_SUGGESTIONS = ['CLAUDE.md', 'AGENTS.md', 'README.md', 'docs/*.md', 'GEMINI.md'];

// Документация проекта: агент сам находит её или ведёт только список; раз в N итераций сверяет с кодом и сжимает
export function DocsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const set = (docs: Partial<ProjectConfig['docs']>): void =>
    patch(current => ({ ...current, docs: { ...current.docs, ...docs } }));
  const docs = config.docs;
  const every = docs.everyIterations;
  const addFile = (file: string): void => {
    const clean = file.trim();
    if (!clean || docs.files.includes(clean) || !/^[\w./*-]+$/.test(clean)) return;
    set({ files: [...docs.files, clean] });
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-5">
      <div
        className="grid grid-cols-2 gap-2"
        role="radiogroup"
        aria-label="Какую документацию вести">
        {(
          [
            {
              scope: 'auto',
              title: 'Агент находит сам',
              about:
                'Файлы агентов в корне и подпапках, README, docs/ и подобное. Файлы ниже — обязательные',
            },
            {
              scope: 'listed',
              title: 'Только список',
              about: 'Агент трогает только файлы ниже, остальную документацию не меняет',
            },
          ] as const
        ).map(option => (
          <button
            key={option.scope}
            type="button"
            role="radio"
            aria-checked={docs.scope === option.scope}
            onClick={() => set({ scope: option.scope })}
            className="flex flex-col gap-1 rounded-lg border border-line bg-raised px-4 py-3 text-left transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:bg-ink-soft">
            <span className="text-[13.5px] font-semibold">{option.title}</span>
            <span className="text-[12px] leading-snug text-text-3">{option.about}</span>
          </button>
        ))}
      </div>
      <Field
        label={docs.scope === 'auto' ? 'Обязательные файлы' : 'Файлы'}
        hint="Пути от корня каждого репозитория, можно шаблоны: docs/*.md. CLAUDE.md читает Claude Code, AGENTS.md — Codex и большинство агентов"
        htmlFor={`${id}-file`}>
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {docs.files.map(file => (
              <span
                key={file}
                className="inline-flex items-center gap-1 rounded border border-line bg-sunken py-0.5 pr-1 pl-2 font-mono text-[12px]">
                {file}
                <button
                  type="button"
                  aria-label={`Убрать ${file}`}
                  disabled={docs.files.length === 1}
                  onClick={() => set({ files: docs.files.filter(item => item !== file) })}
                  className="rounded p-0.5 text-text-3 hover:text-fail disabled:opacity-30">
                  <Trash2 className="size-3" aria-hidden />
                </button>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={`${id}-file`}
              className="max-w-[240px] font-mono"
              placeholder="docs/ARCHITECTURE.md"
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  addFile(draft);
                }
              }}
            />
            {DOCS_FILE_SUGGESTIONS.filter(option => !docs.files.includes(option)).map(option => (
              <button
                key={option}
                type="button"
                onClick={() => addFile(option)}
                className="rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 hover:border-line-strong hover:text-text">
                + {option}
              </button>
            ))}
          </div>
        </div>
      </Field>
      <Switch
        id={`${id}-optimize`}
        checked={docs.optimize}
        onChange={optimize => set({ optimize })}
        label="Оптимизировать"
        description="Убирать повторы между файлами и устаревшее, держать коротко: документацию читает каждая сессия, лишнее стоит токенов"
      />
      <Field
        label="Сверять с кодом"
        htmlFor={`${id}-every`}
        hint={
          every > 0
            ? `После каждых ${every} задач с коммитами — своя итерация «Документация» в «Ходе»: агент правит устаревшее и дописывает новое отдельным коммитом docs`
            : 'Не сверять: агент правит документацию только сам по себе'
        }>
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-text-2">раз в</span>
          <Input
            id={`${id}-every`}
            type="number"
            min={0}
            max={100}
            className="w-[90px] font-mono"
            value={every}
            onChange={event =>
              set({
                everyIterations: Math.max(
                  0,
                  Math.min(100, Math.round(Number(event.target.value) || 0)),
                ),
              })
            }
          />
          <span className="text-[13px] text-text-2">задач · 0 — выключено</span>
        </div>
      </Field>
    </div>
  );
}

const BRANCH_MODE_OPTIONS: { value: BranchMode; title: string; about: string }[] = [
  {
    value: 'current',
    title: 'В текущие ветки',
    about: 'Цикл коммитит туда, где стоят репозитории в момент запуска',
  },
  {
    value: 'run',
    title: 'Ветка на запуск',
    about: 'Тихий режим: новая ветка с префиксом и датой, основные ветки не тронуты',
  },
  {
    value: 'task',
    title: 'Ветка на задачу',
    about: 'Каждая задача бэклога в своей ветке с именем по смыслу: feat/…, fix/…',
  },
];
const TASK_BRANCH_PATTERN_SUGGESTIONS = [TASK_BRANCH_PATTERN, 'feature/{slug}', 'autopilot/{slug}'];
const SUGGESTION_CLASS =
  'rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 hover:border-line-strong hover:text-text';

// Ветки, коммиты, пуш и слияние: куда коммитит цикл (один режим), пожелания к коммитам и что можно агенту
export function BranchEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const set = <K extends keyof LoopSettings>(key: K, value: LoopSettings[K]): void =>
    patch(current => ({ ...current, loop: { ...current.loop, [key]: value } }));
  const setGit = <K extends keyof GitSettings>(key: K, value: GitSettings[K]): void =>
    patch(current => ({
      ...current,
      loop: { ...current.loop, git: { ...current.loop.git, [key]: value } },
    }));
  const { branchMode, git } = config.loop;
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4">
        <h3 className="text-[13.5px] font-semibold">Куда коммитит цикл</h3>
        <ChoiceCards
          label="Куда коммитит цикл"
          value={branchMode}
          options={BRANCH_MODE_OPTIONS}
          onChange={mode => set('branchMode', mode)}
        />
        {branchMode === 'run' ? (
          <RunBranchFields config={config} onPrefix={prefix => set('branchPrefix', prefix)} />
        ) : null}
        {branchMode === 'task' ? (
          <TaskBranchFields
            git={git}
            onPattern={pattern => setGit('taskBranchPattern', pattern)}
            onBase={base => setGit('taskBranchBase', base)}
          />
        ) : null}
      </section>
      <section className="flex flex-col gap-2 border-t border-line pt-5">
        <Field
          label="Пожелания к коммитам и веткам"
          htmlFor={`${id}-commit-rules`}
          hint="Своими словами: формат сообщений, язык, глаголы, scope, что нельзя. Попадает в промпт каждой сессии, которая коммитит. Пусто — агент коммитит как привык">
          <Textarea
            id={`${id}-commit-rules`}
            rows={5}
            maxLength={4000}
            placeholder="Например: описание на английском, без слов через дефис; scope — имя модуля; не добавляй Co-Authored-By"
            value={git.commitRules}
            onChange={event => setGit('commitRules', event.target.value)}
          />
        </Field>
        {git.commitRules.trim() !== DEFAULT_COMMIT_RULES ? (
          <button
            type="button"
            className={`self-start ${SUGGESTION_CLASS}`}
            onClick={() =>
              setGit(
                'commitRules',
                git.commitRules.trim()
                  ? `${DEFAULT_COMMIT_RULES}\n${git.commitRules.trim()}`
                  : DEFAULT_COMMIT_RULES,
              )
            }>
            + Conventional Commits
          </button>
        ) : null}
      </section>
      <section className="flex flex-col gap-4 border-t border-line pt-5">
        <h3 className="text-[13.5px] font-semibold">Пуш и слияние</h3>
        <Switch
          id={`${id}-push-branch`}
          checked={config.loop.pushBranch}
          onChange={value => set('pushBranch', value)}
          label="Цикл отправляет ветки после запуска"
          description="git push -u origin в репозиториях с origin, когда цикл остановится: ветку запуска или ветки задач"
        />
        <Switch
          id={`${id}-agent-push`}
          checked={config.loop.agentPush}
          onChange={value => set('agentPush', value)}
          label="Агенту можно пушить самому"
          description="git push и gh pr create. Выключено: у любого агента команда обрывается, сессия идёт дальше"
        />
        <Switch
          id={`${id}-agent-merge`}
          checked={config.loop.agentMerge}
          onChange={value => set('agentMerge', value)}
          label="Агенту можно вливать в main и master"
          description="git merge, переход на main или master, gh pr merge. Выключено: команда обрывается у любого агента"
        />
      </section>
    </div>
  );
}

const BRANCH_PREFIX_PATTERN = /^[\w./-]+$/;
const BRANCH_PREFIX_SUGGESTIONS = ['night', 'autopilot', 'agent', 'auto/loop'];

// Ветка запуска: префикс и пример полного имени
function RunBranchFields({
  config,
  onPrefix,
}: {
  config: ProjectConfig;
  onPrefix: (prefix: string) => void;
}) {
  const id = useId();
  const prefix = config.loop.branchPrefix;
  const valid =
    BRANCH_PREFIX_PATTERN.test(prefix) && !prefix.endsWith('/') && !prefix.startsWith('/');
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  const example = `${prefix || '…'}/${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return (
    <Field label="Префикс ветки" htmlFor={`${id}-branch`}>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={`${id}-branch`}
          className="max-w-[240px] font-mono"
          value={prefix}
          aria-invalid={!valid}
          onChange={event => onPrefix(event.target.value.trim())}
        />
        {BRANCH_PREFIX_SUGGESTIONS.filter(option => option !== prefix).map(option => (
          <button
            key={option}
            type="button"
            onClick={() => onPrefix(option)}
            className={SUGGESTION_CLASS}>
            {option}
          </button>
        ))}
      </div>
      <p className={`mt-2 text-[12.5px] ${valid ? 'text-text-3' : 'text-fail'}`}>
        {valid ? (
          <>
            Например: <span className="font-mono text-text-2">{example}</span>, откаты —{' '}
            <span className="font-mono text-text-2">{example}-failed-N</span>
          </>
        ) : (
          'Такой префикс git не примет: оставь латиницу, цифры, . _ - и / между словами'
        )}
      </p>
    </Field>
  );
}

// Ветка на задачу: шаблон имени и от чего растёт ветка
function TaskBranchFields({
  git,
  onPattern,
  onBase,
}: {
  git: GitSettings;
  onPattern: (pattern: string) => void;
  onBase: (base: TaskBranchBase) => void;
}) {
  const id = useId();
  const pattern = git.taskBranchPattern;
  const valid = /^[\w./{}-]+$/.test(pattern) && pattern.includes('{slug}');
  const example = pattern.replaceAll('{type}', 'feat').replaceAll('{slug}', 'item-durability');
  return (
    <>
      <Field
        label="Шаблон имени ветки"
        hint="{type} — вид изменения (feat, fix, refactor…), {slug} — короткое имя задачи латиницей. Имя предлагает продакт-менеджер, без него — по тегам и названию задачи"
        htmlFor={`${id}-pattern`}>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={`${id}-pattern`}
            className="max-w-[240px] font-mono"
            value={pattern}
            aria-invalid={!valid}
            onChange={event => onPattern(event.target.value.trim())}
          />
          {TASK_BRANCH_PATTERN_SUGGESTIONS.filter(option => option !== pattern).map(option => (
            <button
              key={option}
              type="button"
              onClick={() => onPattern(option)}
              className={SUGGESTION_CLASS}>
              {option}
            </button>
          ))}
        </div>
        <p className={`mt-2 text-[12.5px] ${valid ? 'text-text-3' : 'text-fail'}`}>
          {valid ? (
            <>
              Например: <span className="font-mono text-text-2">{example}</span>
            </>
          ) : (
            'Нужен {slug}; остальное — латиница, цифры, . _ - и /'
          )}
        </p>
      </Field>
      <Field
        label="От чего растёт ветка задачи"
        hint="Задачи часто опираются на код прошлых: от ветки прошлой задачи следующая его видит">
        <Select
          aria-label="От чего растёт ветка задачи"
          className="max-w-[420px]"
          value={git.taskBranchBase}
          onChange={event => {
            const base = TASK_BRANCH_BASES.find(option => option === event.target.value);
            if (base) onBase(base);
          }}>
          <option value="stack">От ветки прошлой задачи (стопкой)</option>
          <option value="start">От ветки, где стоял репозиторий при запуске</option>
        </Select>
      </Field>
    </>
  );
}

// Тонкая настройка цикла: таймауты, паузы, починки, сон, запрещённые команды
export function LoopTuningEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const set = <K extends keyof LoopSettings>(key: K, value: LoopSettings[K]): void =>
    patch(current => ({ ...current, loop: { ...current.loop, [key]: value } }));
  return (
    <div className="flex flex-col gap-6">
      <NumberFields
        config={config}
        patch={patch}
        fields={NUMBER_FIELDS.filter(field => !BASIC_LIMITS.includes(field.key))}
      />
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-sleep`}
          checked={config.loop.preventSleep}
          onChange={value => set('preventSleep', value)}
          label="Не давать компьютеру засыпать"
          description="Пока цикл работает"
        />
      </div>
      <BannedCommandsEditor
        patterns={config.loop.bannedCommands}
        onChange={value => set('bannedCommands', value)}
      />
    </div>
  );
}

// Запрещённые команды: по шаблону на строку. Строки правятся черновиком, в конфигурацию уходят только верные шаблоны
function BannedCommandsEditor({
  patterns,
  onChange,
}: {
  patterns: string[];
  onChange: (patterns: string[]) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(patterns.join('\n'));
  const lines = draft
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0);
  const invalid = lines.filter(line => !isValidPattern(line));
  return (
    <Field
      label="Запрещённые команды"
      htmlFor={`${id}-banned`}
      hint="Регулярное выражение на строку, сравнивается с командой агента. Попавшую команду цикл останавливает и объясняет агенту запрет"
      error={invalid.length > 0 ? `Неверные шаблоны: ${invalid.join(', ')}` : null}>
      <Textarea
        id={`${id}-banned`}
        rows={4}
        className="font-mono text-[12.5px]"
        placeholder={'git push\nload:bots .* [2-9][0-9]{2}'}
        value={draft}
        onChange={event => {
          setDraft(event.target.value);
          const next = event.target.value
            .split('\n')
            .map(line => line.trim())
            .filter(line => line.length > 0);
          if (next.every(isValidPattern)) onChange(next);
        }}
      />
    </Field>
  );
}

export function AgentEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const env = Object.entries(config.agent.env);
  const setEnv = (entries: [string, string][]): void =>
    patch(current => ({
      ...current,
      agent: { ...current.agent, env: Object.fromEntries(entries) },
    }));
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="mb-2 text-[13px] font-medium">Переменные окружения сессии</p>
        <div className="flex flex-col gap-2">
          {env.map(([key, value], index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <Input
                aria-label="Переменная"
                className="font-mono text-[12.5px]"
                value={key}
                onChange={event =>
                  setEnv(
                    env.map((entry, i) => (i === index ? [event.target.value, entry[1]] : entry)),
                  )
                }
              />
              <Input
                aria-label="Значение"
                className="font-mono text-[12.5px]"
                value={value}
                onChange={event =>
                  setEnv(
                    env.map((entry, i) => (i === index ? [entry[0], event.target.value] : entry)),
                  )
                }
              />
              <IconButton
                icon={Trash2}
                label="Убрать переменную"
                className="hover:text-fail"
                onClick={() => setEnv(env.filter((_, i) => i !== index))}
              />
            </div>
          ))}
        </div>
        <Button
          size="sm"
          variant="ghost"
          icon={Plus}
          className="mt-2"
          onClick={() => setEnv([...env, ['CLAUDE_CODE_', '']])}>
          Добавить переменную
        </Button>
      </div>
      <Field
        label="Дополнительные аргументы CLI"
        hint="По одному на строку, передаются claude как есть"
        htmlFor={`${id}-args`}>
        <Textarea
          id={`${id}-args`}
          rows={3}
          className="font-mono text-[12.5px]"
          value={config.agent.extraArgs.join('\n')}
          onChange={event =>
            patch(current => ({
              ...current,
              agent: {
                ...current.agent,
                extraArgs: event.target.value.split('\n').filter(line => line.trim()),
              },
            }))
          }
        />
      </Field>
    </div>
  );
}

// Какие задачи агент заводит сам: выключенный вид он не добавит в бэклог ни при планировании, ни при разбиении
export function FocusEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const toggle = (kind: TaskFocusKind, on: boolean): void =>
    patch(current => {
      const next = on ? [...current.focus, kind] : current.focus.filter(entry => entry !== kind);
      // Хотя бы один вид должен остаться: иначе агенту нечего планировать
      return next.length === 0
        ? current
        : { ...current, focus: TASK_FOCUS_KINDS.filter(entry => next.includes(entry)) };
    });
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
      {TASK_FOCUS_KINDS.map(kind => (
        <Switch
          key={kind}
          id={`${id}-${kind}`}
          checked={config.focus.includes(kind)}
          onChange={value => toggle(kind, value)}
          label={TASK_FOCUS_LABELS[kind].label}
          description={TASK_FOCUS_LABELS[kind].prompt}
        />
      ))}
    </div>
  );
}

// Проверка новых задач после итерации: что сверять и что делать с отклонёнными
export function BacklogReviewEditor({
  config,
  patch,
  rootDir,
}: {
  config: ProjectConfig;
  patch: Patch;
  rootDir?: string;
}) {
  const id = useId();
  const review = config.loop.backlogReview;
  const set = (change: Partial<BacklogReviewSettings>): void =>
    patch(current => ({
      ...current,
      loop: { ...current.loop, backlogReview: { ...current.loop.backlogReview, ...change } },
    }));
  const focusRestricted = config.focus.length < TASK_FOCUS_KINDS.length;
  // Проверка смотрит задачи, заведённые агентом. Задачи продакт-менеджера она не трогает: он сам сверяет их с целью,
  // поэтому, пока задачи ставит он, раздел неактивен, а значения сохраняются до возврата к агенту
  const author = taskAuthor(config.workflow);
  return (
    <fieldset disabled={author === 'pm'} className="flex min-w-0 flex-col gap-5">
      {author === 'pm' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">
          Задачи ставит продакт-менеджер и сам сверяет их с целью проекта, а агент новых не заводит:
          проверка не нужна. Она заработает, если выбрать «Агент заводит сам» в «Доводке, приёмке и
          задачах».
        </p>
      ) : author === 'human' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">
          Задачи ставишь ты: проверка сработает только на задачи сессии «Спланировать задачи».
        </p>
      ) : null}
      <div
        className={`flex flex-col gap-4 rounded-lg border border-line bg-raised p-4 ${author === 'pm' ? 'opacity-50' : ''}`}>
        <Switch
          id={`${id}-enabled`}
          checked={review.enabled}
          onChange={value => set({ enabled: value })}
          label="Проверять новые задачи"
          description={`После итерации, которая дописала задачи, их сверяет модель профиля «Отчёт» (${config.models.summary.model}). Стоит центы`}
        />
        {review.enabled ? (
          <>
            <Switch
              id={`${id}-focus`}
              checked={review.checkFocus}
              onChange={value => set({ checkFocus: value })}
              label="Сверять с фокусом задач"
              description={
                focusRestricted
                  ? 'Задачи выключенных видов отклоняются'
                  : 'Сейчас в фокусе все виды: сверять не с чем'
              }
            />
            <Switch
              id={`${id}-blocked`}
              checked={review.checkBlocked}
              onChange={value => set({ checkBlocked: value })}
              label="Сверять с заблокированными задачами"
              description="Задачи о том, что уже отклонено или отложено, отклоняются"
            />
          </>
        ) : null}
      </div>
      {review.enabled && author !== 'pm' ? (
        <>
          <Field label="Отклонённые задачи" htmlFor={`${id}-action`}>
            <Select
              id={`${id}-action`}
              className="max-w-[420px]"
              value={review.action}
              onChange={event => set({ action: event.target.value === 'flag' ? 'flag' : 'block' })}>
              <option value="block">Блокировать с причиной</option>
              <option value="flag">Оставлять, только предупреждать</option>
            </Select>
          </Field>
          <Field
            label="Свои правила"
            hint="Чего агенту нельзя заводить, своими словами. Например: не заводить задачи на документацию"
            htmlFor={`${id}-rules`}
            action={
              rootDir ? (
                <AiFieldButton
                  field="backlogRules"
                  target={{ rootDir, config }}
                  config={config}
                  value={review.rules}
                  onApply={rules => set({ rules })}
                />
              ) : null
            }>
            <Textarea
              id={`${id}-rules`}
              rows={3}
              value={review.rules}
              onChange={event => set({ rules: event.target.value })}
            />
          </Field>
        </>
      ) : null}
    </fieldset>
  );
}

// Модели очереди ревьюеров для одной роли (ревью кода, продакт-менеджер): порядок общий, модель и усилие у каждой
// роли свои. Пустое поле убирает запись, и агент работает унаследованной моделью (inherited, например «Ревью кода»
// у техревью задачи), без неё — моделью своего профиля «Планирование»
export function QueueModelsEditor({
  config,
  models,
  inherited = [],
  inheritedLabel = 'как в планировании',
  title,
  role,
  firstLabel,
  onChange,
}: {
  config: ProjectConfig;
  models: TagModel[];
  inherited?: TagModel[];
  inheritedLabel?: string;
  title: string;
  role: string;
  firstLabel: string;
  onChange: (models: TagModel[]) => void;
}) {
  const queue = reviewerQueue(config, [
    ...models,
    ...inherited.filter(item => !models.some(entry => entry.agent === item.agent)),
  ]);
  const setModel = (setup: AgentSetup, change: Partial<TagModel>): void => {
    const key = agentKey(setup);
    const current = models.find(item => item.agent === key) ?? {
      agent: key,
      model: setup.models.plan.model,
      effort: setup.models.plan.effort,
    };
    const next = { ...current, ...change };
    const others = models.filter(item => item.agent !== key);
    onChange(next.model.trim() ? [...others, next] : others);
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[13px] font-medium">{title}</p>
      <div className="flex flex-col divide-y divide-line rounded-lg border border-line">
        {queue.map((entry, index) => {
          const own = models.find(item => item.agent === agentKey(entry.setup));
          return (
            <div
              key={agentKey(entry.setup)}
              className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.8fr)] items-center gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-medium">
                  {index + 1}. {agentTitle(entry.setup)}
                </p>
                <p className="text-[12px] text-text-3">
                  {index === 0 ? firstLabel : 'если у предыдущих кончился лимит'}
                </p>
              </div>
              <Input
                aria-label={`Модель (${role}) ${agentTitle(entry.setup)}`}
                className="font-mono text-[13px]"
                value={own?.model ?? ''}
                placeholder={`${entry.model} — ${inherited.some(item => item.agent === agentKey(entry.setup)) ? inheritedLabel : 'как в планировании'}`}
                onChange={event => setModel(entry.setup, { model: event.target.value })}
              />
              <Select
                aria-label={`Усилие (${role}) ${agentTitle(entry.setup)}`}
                value={entry.effort}
                onChange={event => {
                  const effort = event.target.value;
                  if (isEffort(effort))
                    setModel(entry.setup, { model: own?.model ?? entry.model, effort });
                }}>
                {EFFORTS_BY_AGENT[entry.setup.provider].map(effort => (
                  <option key={effort} value={effort}>
                    {EFFORT_TEXT[effort]}
                  </option>
                ))}
              </Select>
            </div>
          );
        })}
      </div>
      <p className="text-[12.5px] text-text-3">
        Сейчас:{' '}
        {queue
          .map(entry => `${agentTitle(entry.setup)} (${entry.model}, ${EFFORT_TEXT[entry.effort]})`)
          .join(' → при лимите ')}
      </p>
    </div>
  );
}

// Независимое ревью кода: кто ревьюит (очередь с моделью у каждого), когда и что; находки становятся задачами [review]
export function CodeReviewEditor({
  config,
  patch,
  rootDir,
}: {
  config: ProjectConfig;
  patch: Patch;
  rootDir?: string;
}) {
  const id = useId();
  const review = config.review;
  const chain = agentChain(config);
  const primary = chain[0];
  const autoFirst = chain.find(setup => setup.provider !== primary?.provider) ?? primary;
  const set = (change: Partial<CodeReviewSettings>): void =>
    patch(current => ({ ...current, review: { ...current.review, ...change } }));
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-enabled`}
          checked={review.enabled}
          onChange={value => set({ enabled: value })}
          label="Ревьюить автоматически"
          description={`Раз в ${review.everyIterations} итераций с коммитами — отдельная итерация ревью. Вручную ревью запускается кнопкой «Ревью» в шапке проекта всегда, даже когда автоматическое выключено`}
        />
        {review.enabled ? (
          <Field
            label="Как часто"
            hint="Раз во столько итераций с коммитами"
            htmlFor={`${id}-every`}>
            <Input
              id={`${id}-every`}
              type="number"
              min={1}
              max={100}
              className="w-[120px] font-mono"
              value={review.everyIterations}
              onChange={event =>
                set({
                  everyIterations: Math.max(
                    1,
                    Math.min(100, Math.round(Number(event.target.value) || 1)),
                  ),
                })
              }
            />
          </Field>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed text-text-2">
        <p>
          <span className="font-medium text-text">Что ревьюится.</span> Новые коммиты каждого
          репозитория — те, которых ещё не видел ни один ревьюер. После ревью цикл отмечает, до
          какого коммита всё проверено, и следующее ревью начинает с этого места. Первое ревью берёт
          коммиты ветки от ответвления от main; если работа идёт прямо в main, первое ревью
          проверяет репозиторий целиком. Ручное ревью можно запустить и по всему проекту.
        </p>
        <p>
          <span className="font-medium text-text">Что дальше.</span> Ревьюер код не правит: его
          правки откатываются. Находки не ниже порога встают задачами [review] в начало бэклога, и
          цикл исправляет их первыми.
        </p>
      </div>
      <Field
        label="Первый ревьюер"
        hint={
          chain.length > 1
            ? 'Остальные агенты очереди ревьюят по порядку, если у предыдущего кончился лимит'
            : 'В очереди один агент: добавь запасного другого провайдера, чтобы ревью делала независимая модель'
        }
        htmlFor={`${id}-reviewer`}>
        <Select
          id={`${id}-reviewer`}
          className="max-w-[420px]"
          value={review.reviewer}
          onChange={event => set({ reviewer: event.target.value })}>
          <option value={REVIEWER_AUTO}>
            Авто — агент другого провайдера, чем основной
            {autoFirst ? ` (сейчас ${agentTitle(autoFirst)})` : ''}
          </option>
          {chain.map((setup, index) => (
            <option key={agentKey(setup)} value={agentKey(setup)}>
              {agentTitle(setup)}
              {index === 0 ? ' — основной агент проекта' : ` — запасной №${index}`}
            </option>
          ))}
        </Select>
      </Field>
      <QueueModelsEditor
        config={config}
        models={review.models}
        title="Модели ревью по очереди"
        role="ревью"
        firstLabel="ревьюит первым"
        onChange={models => set({ models })}
      />
      <Field
        label="Задачи из находок"
        hint="Находки ниже порога остаются только в отчёте ревью (logs/review-NNN.json)"
        htmlFor={`${id}-severity`}>
        <Select
          id={`${id}-severity`}
          className="max-w-[320px]"
          value={review.minSeverity}
          onChange={event => {
            const value = REVIEW_SEVERITIES.find(item => item === event.target.value);
            if (value) set({ minSeverity: value });
          }}>
          {REVIEW_SEVERITIES.map(severity => (
            <option key={severity} value={severity}>
              {SEVERITY_CHOICES[severity]}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Свои правила ревью"
        hint="На что смотреть особо и что не считать дефектом. Например: проверять миграции и индексы"
        htmlFor={`${id}-rules`}
        action={
          rootDir ? (
            <AiFieldButton
              field="reviewRules"
              target={{ rootDir, config }}
              config={config}
              value={review.rules}
              onApply={rules => set({ rules })}
            />
          ) : null
        }>
        <Textarea
          id={`${id}-rules`}
          rows={3}
          value={review.rules}
          onChange={event => set({ rules: event.target.value })}
        />
      </Field>
    </div>
  );
}

// Готовые субагенты для быстрого старта: добавляются копией и правятся как свои
const SUBAGENT_TEMPLATES: Subagent[] = [
  {
    name: 'reviewer',
    description:
      'Перед коммитом: проверить свежие правки на ошибки, гонки и нарушения правил проекта',
    prompt:
      'Ты ревьюер. Прочитай изменения (git diff), найди ошибки логики, гонки, утечки и нарушения правил из документа проекта. Ответь списком находок с файлом и строкой, без правок кода.',
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    models: [],
  },
  {
    name: 'explorer',
    description: 'Найти в кодовой базе, где и как устроено нужное, не засоряя основной контекст',
    prompt:
      'Ты разведчик. Найди файлы и места, относящиеся к вопросу, и коротко объясни, как это устроено. Код не меняй.',
    tools: ['Read', 'Grep', 'Glob'],
    models: [],
  },
];

// Субагенты проекта: описываются один раз, модель — отдельно у каждого агента очереди.
// Claude Code получает их своими субагентами, агенты без такой поддержки — ролями в промпте
export function SubagentsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const chain = agentChain(config);
  const update = (index: number, change: Partial<Subagent>): void =>
    patch(current => ({
      ...current,
      subagents: current.subagents.map((item, i) => (i === index ? { ...item, ...change } : item)),
    }));
  const add = (template: Subagent | null): void =>
    patch(current => {
      const taken = new Set(current.subagents.map(item => item.name));
      const base = template ?? {
        name: 'helper',
        description: '',
        prompt: '',
        tools: [],
        models: [],
      };
      let name = base.name;
      for (let suffix = 2; taken.has(name); suffix += 1) name = `${base.name}-${suffix}`;
      return { ...current, subagents: [...current.subagents, { ...base, name }] };
    });
  const unused = SUBAGENT_TEMPLATES.filter(
    template => !config.subagents.some(item => item.name === template.name),
  );
  return (
    <div className="flex flex-col gap-3">
      {config.subagents.map((subagent, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
          <div className="grid grid-cols-[200px_minmax(0,1fr)_auto] items-start gap-3">
            <Field label="Имя" htmlFor={`${id}-${index}-name`} hint="латиница и дефис">
              <Input
                id={`${id}-${index}-name`}
                className="font-mono text-[13px]"
                value={subagent.name}
                onChange={event =>
                  update(index, {
                    name: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                  })
                }
              />
            </Field>
            <Field
              label="Когда звать"
              htmlFor={`${id}-${index}-description`}
              hint="По этому описанию агент решает, поручить ли работу субагенту">
              <Input
                id={`${id}-${index}-description`}
                value={subagent.description}
                onChange={event => update(index, { description: event.target.value })}
              />
            </Field>
            <IconButton
              icon={Trash2}
              label={`Убрать субагента ${subagent.name}`}
              className="mt-7 hover:text-fail"
              onClick={() =>
                patch(current => ({
                  ...current,
                  subagents: current.subagents.filter((_, i) => i !== index),
                }))
              }
            />
          </div>
          <Field label="Инструкция" htmlFor={`${id}-${index}-prompt`}>
            <Textarea
              id={`${id}-${index}-prompt`}
              rows={3}
              value={subagent.prompt}
              onChange={event => update(index, { prompt: event.target.value })}
            />
          </Field>
          <Field
            label="Инструменты"
            htmlFor={`${id}-${index}-tools`}
            hint="Через пробел, например Read Grep Bash; пусто — все инструменты агента. Действует у Claude">
            <Input
              id={`${id}-${index}-tools`}
              className="font-mono text-[13px]"
              value={subagent.tools.join(' ')}
              onChange={event =>
                update(index, { tools: event.target.value.split(/\s+/).filter(Boolean) })
              }
            />
          </Field>
          <div className="flex flex-col gap-1.5 border-t border-line pt-3">
            <p className="text-[12.5px] text-text-3">
              Модель по агентам очереди. Пусто — модель, которой идёт сессия
            </p>
            {chain.map((agent, position) => {
              const key = agentKey(agent);
              const own = subagent.models.find(item => item.agent === key);
              const native = agent.provider === 'claude';
              return (
                <div
                  key={position}
                  className="grid grid-cols-[minmax(0,1fr)_200px] items-center gap-3">
                  <p className="truncate text-[13px] text-text-2">
                    {agentTitle(agent)}
                    <span className="text-text-3">
                      {position === 0 ? ' · основной' : ` · запасной ${position}`}
                      {native ? '' : ' · роль в промпте'}
                    </span>
                  </p>
                  {native ? (
                    <Input
                      aria-label={`Модель субагента ${subagent.name}: ${agentTitle(agent)}`}
                      list={`${id}-models`}
                      className="font-mono text-[13px]"
                      value={own?.model ?? ''}
                      placeholder="как у сессии"
                      onChange={event => {
                        const model = event.target.value;
                        const others = subagent.models.filter(item => item.agent !== key);
                        update(index, {
                          models: model.trim() ? [...others, { agent: key, model }] : others,
                        });
                      }}
                    />
                  ) : (
                    <span className="text-[12px] text-text-3">
                      своих субагентов нет — выполнит сам
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <datalist id={`${id}-models`}>
        {MODEL_SUGGESTIONS.claude.map(model => (
          <option key={model} value={model} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => add(null)}>
          Добавить субагента
        </Button>
        {unused.map(template => (
          <Button key={template.name} size="sm" variant="ghost" onClick={() => add(template)}>
            + {template.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

const PROTECTED_SUGGESTIONS = ['.env*', 'migrations/**', '*.pem', 'secrets/**'];

// Запретные пути проекта: правку любым агентом сторож отменит после сессии; Claude получает запрет заранее
export function ProtectedPathsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const items = config.protectedPaths;
  const set = (protectedPaths: ProjectConfig['protectedPaths']): void =>
    patch(current => ({ ...current, protectedPaths }));
  const add = (pattern: string): void => {
    if (items.some(item => item.pattern === pattern)) return;
    set([...items, { pattern, access: 'write' }]);
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[12.5px] leading-relaxed text-text-3">
        Правило действует для всех агентов очереди: правку запретного файла — инструментом, командой
        оболочки или коммитом — цикл отменит после сессии и сообщит в журнал. Claude Code получает
        запрет ещё и заранее. Запрет чтения заранее работает только у Claude, остальным агентам он
        передаётся в промпте.
      </p>
      {items.map((item, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_220px_auto] items-center gap-3">
          <Input
            aria-label={`Путь ${index + 1}`}
            className="font-mono text-[13px]"
            value={item.pattern}
            placeholder=".env*"
            onChange={event =>
              set(
                items.map((other, i) =>
                  i === index ? { ...other, pattern: event.target.value } : other,
                ),
              )
            }
          />
          <Select
            aria-label={`Запрет для ${item.pattern}`}
            value={item.access}
            onChange={event => {
              const access = event.target.value === 'all' ? 'all' : 'write';
              set(items.map((other, i) => (i === index ? { ...other, access } : other)));
            }}>
            <option value="write">не менять</option>
            <option value="all">не трогать вообще (и не читать)</option>
          </Select>
          <IconButton
            icon={Trash2}
            label={`Убрать запрет ${item.pattern}`}
            className="hover:text-fail"
            onClick={() => set(items.filter((_, i) => i !== index))}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2" id={id}>
        <Button
          size="sm"
          variant="ghost"
          icon={Plus}
          onClick={() => set([...items, { pattern: '', access: 'write' }])}>
          Добавить путь
        </Button>
        {PROTECTED_SUGGESTIONS.filter(pattern => !items.some(item => item.pattern === pattern)).map(
          pattern => (
            <button
              key={pattern}
              type="button"
              onClick={() => add(pattern)}
              className="rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 hover:border-line-strong hover:text-text">
              + {pattern}
            </button>
          ),
        )}
      </div>
      <p className="text-[12px] text-text-3">
        Путь от корня каждого репозитория, шаблоны * и **. Без слэша — в любой папке: .env* закроет
        все .env файлы.
      </p>
    </div>
  );
}

// Память цикла: порог, после которого старшие записи decisions.md и analysis.md уходят в архив
export function MemoryEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const limit = config.memory.compactTokens;
  return (
    <Field
      label="Архивировать память цикла"
      htmlFor={`${id}-compact`}
      hint={
        limit > 0
          ? `decisions.md или analysis.md больше ≈${limit.toLocaleString('ru-RU')} токенов после итерации отдаёт старшие записи в .autopilot/archive — без модели и без потерь; агент ищет там поиском`
          : 'Не архивировать: файлы растут, пока не перенесёшь записи кнопкой на вкладке «Файлы и промпты»'
      }>
      <div className="flex items-center gap-2">
        <span className="text-[13px] text-text-2">от</span>
        <Input
          id={`${id}-compact`}
          type="number"
          min={0}
          max={200000}
          step={1000}
          className="w-[120px] font-mono"
          value={limit}
          onChange={event =>
            patch(current => ({
              ...current,
              memory: {
                compactTokens: Math.max(
                  0,
                  Math.min(200_000, Math.round(Number(event.target.value) || 0)),
                ),
              },
            }))
          }
        />
        <span className="text-[13px] text-text-2">токенов · 0 — не архивировать</span>
      </div>
    </Field>
  );
}
