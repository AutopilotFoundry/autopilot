import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans } from 'react-i18next';

import { AUTOPILOT_TRAILER } from '@shared/brand';
import { VIDEO_OUTPUT, VIDEO_RENDER } from '@shared/content';
import {
  AGENT_PROVIDERS,
  agentChain,
  agentKey,
  defaultCommitRules,
  EFFORTS,
  focusLabel,
  focusPrompt,
  isValidPattern,
  LIMIT_RETURN_MODES,
  MODEL_PROFILE_KEYS,
  primaryAgent,
  PUSH_BRANCH_SETS,
  REVIEW_SEVERITIES,
  REVIEWER_AUTO,
  reviewerQueue,
  TASK_BRANCH_BASES,
  TASK_BRANCH_PATTERN,
  TASK_FOCUS_KINDS,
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
  PushBranchSet,
  RepoConfig,
  Subagent,
  TagModel,
  TagRule,
  TaskBranchBase,
  TaskFocusKind,
} from '@shared/project-config';

import { call } from '../lib/api';
import { intlTag, t } from '../lib/i18n';
import { useEnvironment, useSettings } from '../lib/queries';
import { useDebounced } from '../lib/use-debounced';
import { severityLabel } from '../lib/vocabulary';

import { AccountsEditor } from './account-editors';
import { AiFieldButton } from './ai-assist';
import { Button, ChoiceCards, Field, IconButton, Input, Select, Switch, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

export function profileText(key: ModelProfileKey): { name: string; about: string } {
  return { name: t(`editors:profile.${key}.name`), about: t(`editors:profile.${key}.about`) };
}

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

export function agentText(provider: AgentProvider): { name: string; about: string } {
  return { name: t(`editors:agent.${provider}.name`), about: t(`editors:agent.${provider}.about`) };
}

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
  if (found === null) return t('editors:ce.checking');
  return found ? t('editors:ce.foundHere') : t('editors:ce.notFoundHere');
}

// Имя агента в очереди и в метках: свой CLI зовётся своим именем или командой
export function agentTitle(agent: Pick<AgentSetup, 'provider' | 'custom'>): string {
  if (agent.provider !== 'custom') return agentText(agent.provider).name;
  return agent.custom?.name || agent.custom?.command || agentText('custom').name;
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
        label={t('editors:ce.limitText')}
        htmlFor={`${id}-limit-pattern`}
        hint={t('editors:ce.limitTextHint')}
        error={patternValid ? null : t('editors:ce.badRegex')}>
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
        label={t('editors:ce.limitCodes')}
        htmlFor={`${id}-limit-codes`}
        hint={t('editors:ce.limitCodesHint')}
        error={codesValid ? null : t('editors:ce.limitCodesError')}>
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
          label={t('editors:ce.fromLibrary')}
          htmlFor={`${id}-preset`}
          hint={t('editors:ce.fromLibraryHint')}>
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
            <option value="">{t('editors:ce.manual')}</option>
            {presets.map(preset => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : (
        <p className="text-[12.5px] text-text-3">{t('editors:ce.libraryNote')}</p>
      )}
      <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-3">
        <Field label={t('editors:ce.name')} htmlFor={`${id}-name`} hint={t('editors:ce.nameHint')}>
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
          label={t('editors:ce.command')}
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
        <Field label={t('editors:ce.args')} htmlFor={`${id}-args`} hint={t('editors:ce.argsHint')}>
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

// Аккаунты своего CLI узнаются по его команде: при её правке список переезжает на новую
function withAccountsMoved(config: ProjectConfig, before: CustomAgent | null, next: CustomAgent) {
  const from = agentKey({ provider: 'custom', custom: before });
  const to = agentKey({ provider: 'custom', custom: next });
  return config.agent.accounts.map(item => (item.agent === from ? { ...item, agent: to } : item));
}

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
        <p className="text-[13.5px] font-medium">{t('editors:ce.fallbacks')}</p>
        <p className="text-[12.5px] text-text-3">{t('editors:ce.fallbacksAbout')}</p>
      </div>
      {fallbacks.map((fallback, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
          <div className="flex items-center gap-3">
            <span className="w-24 text-[13px] font-medium text-text-2">
              {t('editors:ce.fallbackN', { number: index + 1 })}
            </span>
            <Select
              aria-label={t('editors:ce.fallbackAgent', { number: index + 1 })}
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
                  {agentText(provider).name}
                  {found(provider) === false ? t('editors:ce.notFoundSuffix') : ''}
                </option>
              ))}
            </Select>
            <div className="ml-auto flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => patch(current => swapWithPrimary(current, index))}>
                {t('editors:ce.makeMain')}
              </Button>
              <IconButton
                icon={ArrowUp}
                label={t('editors:ce.earlier')}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              />
              <IconButton
                icon={ArrowDown}
                label={t('editors:ce.later')}
                disabled={index === fallbacks.length - 1}
                onClick={() => move(index, 1)}
              />
              <IconButton
                icon={Trash2}
                label={t('editors:ce.removeFallback', { number: index + 1 })}
                className="hover:text-fail"
                onClick={() =>
                  setFallbacks(items => items.filter((_, position) => position !== index))
                }
              />
            </div>
          </div>
          {found(fallback.provider) === false ? (
            <p className="text-[12.5px] text-fail">
              {t('editors:ce.fallbackMissing', { agent: agentText(fallback.provider).name })}
            </p>
          ) : null}
          {fallback.provider === 'custom' ? (
            <CustomAgentFields
              custom={fallback.custom ?? NEW_CUSTOM_AGENT}
              onChange={custom =>
                patch(current => ({
                  ...current,
                  agent: {
                    ...current.agent,
                    accounts: withAccountsMoved(current, fallback.custom, custom),
                    fallbacks: current.agent.fallbacks.map((item, position) =>
                      position === index ? { ...fallback, custom } : item,
                    ),
                  },
                }))
              }
            />
          ) : null}
          <ModelRows
            provider={fallback.provider}
            models={fallback.models}
            onChange={models => update(index, { ...fallback, models })}
            compact
          />
          <Field label={t('editors:ce.extraArgs')} hint={t('editors:ce.extraArgsHint')}>
            <Input
              aria-label={t('editors:ce.fallbackArgs', { number: index + 1 })}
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
        {t('editors:ce.addFallback')}
      </Button>
      {fallbacks.length > 0 ? (
        <Field label={t('editors:ce.limitReturn')} hint={t('editors:ce.limitReturnHint')}>
          <Select
            aria-label={t('editors:ce.limitReturn')}
            className="max-w-[420px]"
            value={config.loop.limitReturn}
            onChange={event => {
              const mode = LIMIT_RETURN_MODES.find(option => option === event.target.value);
              if (mode)
                patch(current => ({ ...current, loop: { ...current.loop, limitReturn: mode } }));
            }}>
            <option value="probe">
              {t('editors:ce.probe', { minutes: config.loop.limitProbeMin })}
            </option>
            <option value="stay">{t('editors:ce.stay')}</option>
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
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('editors:ce.agent')}>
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
              <span className="text-[13.5px] font-semibold">{agentText(provider).name}</span>
              <span
                className={
                  missing
                    ? 'text-[12px] leading-snug text-fail'
                    : 'text-[12px] leading-snug text-text-3'
                }>
                {missing ? t('editors:ce.notFoundAgent') : agentText(provider).about}
              </span>
            </button>
          );
        })}
      </div>
      {config.agent.provider === 'custom' ? (
        <CustomAgentFields
          custom={config.agent.custom ?? NEW_CUSTOM_AGENT}
          onChange={custom =>
            patch(current => ({
              ...current,
              agent: {
                ...current.agent,
                custom,
                accounts: withAccountsMoved(current, current.agent.custom, custom),
              },
            }))
          }
        />
      ) : null}
      <FallbackQueue config={config} patch={patch} />
      <AccountsEditor config={config} patch={patch} title={agentTitle} />
    </div>
  );
}

export function effortText(effort: Effort): string {
  return t(`editors:effort.${effort}`);
}

function isEffort(value: string): value is Effort {
  return EFFORTS.some(effort => effort === value);
}

function isProfile(value: string): value is ModelProfileKey {
  return MODEL_PROFILE_KEYS.some(key => key === value);
}

const CHECK_KINDS: CheckKind[] = ['command', 'ratchet', 'progressive', 'video'];

function isCheckKind(value: string): value is CheckKind {
  return CHECK_KINDS.some(option => option === value);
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
  const video = config.kind === 'content';
  const target = rootDir ? { rootDir, config } : null;
  return (
    <div className="flex flex-col gap-5">
      <Field label={t('editors:ce.title')} htmlFor={`${id}-name`}>
        <Input
          id={`${id}-name`}
          value={config.name}
          onChange={event => patch(current => ({ ...current, name: event.target.value }))}
        />
      </Field>
      <Field
        label={video ? t('editors:ce.ideaContent') : t('editors:ce.idea')}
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
        hint={video ? t('editors:ce.ideaContentHint') : t('editors:ce.ideaHint')}>
        <Textarea
          id={`${id}-idea`}
          rows={5}
          placeholder={video ? t('editors:ce.ideaContentPlaceholder') : undefined}
          value={config.idea}
          onChange={event => patch(current => ({ ...current, idea: event.target.value }))}
        />
      </Field>
      <Field
        label={video ? t('editors:ce.goalsContent') : t('editors:ce.goals')}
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
        hint={video ? t('editors:ce.goalsContentHint') : t('editors:ce.goalsHint')}>
        <Textarea
          id={`${id}-goals`}
          rows={5}
          placeholder={video ? t('editors:ce.goalsContentPlaceholder') : undefined}
          value={config.goals}
          onChange={event => patch(current => ({ ...current, goals: event.target.value }))}
        />
      </Field>
      {/* У видео-проекта один репозиторий в корне: выбирать рабочую папку не из чего */}
      {video ? null : (
        <Field
          label={t('editors:ce.workDir')}
          htmlFor={`${id}-work`}
          hint={t('editors:ce.workDirHint')}>
          <Select
            id={`${id}-work`}
            value={config.workDir}
            onChange={event => patch(current => ({ ...current, workDir: event.target.value }))}>
            {[...new Set(['.', ...config.repos.map(repo => repo.path)])].map(path => (
              <option key={path} value={path}>
                {path === '.' ? t('editors:ce.projectRoot') : path}
              </option>
            ))}
          </Select>
        </Field>
      )}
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
    case 'video':
      return { kind, name, render: VIDEO_RENDER, output: VIDEO_OUTPUT };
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
    const folder = await call('app.pickFolder', { title: t('editors:ce.pickRepo') });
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
        {t('editors:ce.addRepo')}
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
      <legend className="sr-only">{t('editors:ce.repoLegend', { name: repo.name })}</legend>
      <div className="grid grid-cols-[1fr_1.4fr_auto_auto] items-end gap-3">
        <Field label={t('editors:ce.name')} htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            value={repo.name}
            onChange={event => onChange(current => ({ ...current, name: event.target.value }))}
          />
        </Field>
        <Field label={t('editors:ce.path')} htmlFor={`${id}-path`}>
          <Input
            id={`${id}-path`}
            className="font-mono text-[13px]"
            value={repo.path}
            onChange={event => onChange(current => ({ ...current, path: event.target.value }))}
          />
        </Field>
        <Field label={t('editors:ce.role')} htmlFor={`${id}-kind`}>
          <Select
            id={`${id}-kind`}
            value={repo.kind}
            onChange={event =>
              onChange(current => ({
                ...current,
                kind: event.target.value === 'lib' ? 'lib' : 'app',
              }))
            }>
            <option value="app">{t('editors:ce.app')}</option>
            <option value="lib">{t('editors:ce.lib')}</option>
          </Select>
        </Field>
        <IconButton
          icon={Trash2}
          label={t('editors:ce.remove', { name: repo.name })}
          disabled={!canRemove}
          className="mb-0.5 hover:text-fail"
          onClick={onRemove}
        />
      </div>
      {repo.kind === 'lib' ? (
        <div className="mt-3">
          <Field
            label={t('editors:ce.rebuild')}
            htmlFor={`${id}-rebuild`}
            hint={t('editors:ce.rebuildHint')}>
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
        <p className="mb-2 text-[13px] font-medium">{t('editors:ce.checks')}</p>
        {repo.checks.length === 0 ? (
          <p className="mb-2 text-[12.5px] text-text-3">{t('editors:ce.noChecks')}</p>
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
                blankCheck(
                  'command',
                  t('editors:ce.checkN', { number: current.checks.length + 1 }),
                ),
              ],
            }))
          }>
          {t('editors:ce.addCheck')}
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
        aria-label={t('editors:ce.checkKind')}
        value={check.kind}
        onChange={event => {
          if (isCheckKind(event.target.value)) onChange(blankCheck(event.target.value, check.name));
        }}>
        {CHECK_KINDS.map(option => (
          <option key={option} value={option}>
            {t(`editors:checkKind.${option}`)}
          </option>
        ))}
      </Select>
      <Input
        aria-label={t('editors:ce.checkName')}
        value={check.name}
        onChange={event => onChange({ ...check, name: event.target.value })}
      />
      <div className="flex min-w-0 flex-col gap-2">
        {check.kind === 'command' ? (
          <Input
            aria-label={t('editors:ce.command')}
            className="font-mono text-[12.5px]"
            placeholder="npx tsc --noEmit"
            value={check.command}
            onChange={event => onChange({ ...check, command: event.target.value })}
          />
        ) : null}
        {check.kind === 'ratchet' ? (
          <>
            <Input
              aria-label={t('editors:ce.command')}
              className="font-mono text-[12.5px]"
              value={check.command}
              onChange={event => onChange({ ...check, command: event.target.value })}
            />
            <Input
              aria-label={t('editors:ce.errorPattern')}
              className="font-mono text-[12.5px]"
              value={check.countPattern}
              onChange={event => onChange({ ...check, countPattern: event.target.value })}
            />
            <p className="text-[12px] text-text-3">{t('editors:ce.ratchetAbout')}</p>
          </>
        ) : null}
        {check.kind === 'progressive' ? (
          <>
            <Input
              aria-label={t('editors:ce.fullCommand')}
              className="font-mono text-[12.5px]"
              value={check.fullCommand}
              onChange={event => onChange({ ...check, fullCommand: event.target.value })}
            />
            <Input
              aria-label={t('editors:ce.filesCommand')}
              className="font-mono text-[12.5px]"
              value={check.changedCommand}
              onChange={event => onChange({ ...check, changedCommand: event.target.value })}
            />
            <Input
              aria-label={t('editors:ce.globs')}
              className="font-mono text-[12.5px]"
              value={check.globs.join(' ')}
              onChange={event =>
                onChange({ ...check, globs: event.target.value.split(/\s+/).filter(Boolean) })
              }
            />
            <p className="text-[12px] text-text-3">{t('editors:ce.progressiveAbout')}</p>
          </>
        ) : null}
        {check.kind === 'video' ? (
          <>
            <Input
              aria-label={t('editors:ce.renderCommand')}
              className="font-mono text-[12.5px]"
              value={check.render}
              onChange={event => onChange({ ...check, render: event.target.value })}
            />
            <Input
              aria-label={t('editors:ce.renderOutput')}
              className="font-mono text-[12.5px]"
              value={check.output}
              onChange={event => onChange({ ...check, output: event.target.value })}
            />
            <p className="text-[12px] text-text-3">{t('editors:ce.videoAbout')}</p>
          </>
        ) : null}
      </div>
      <IconButton
        icon={Trash2}
        label={t('editors:ce.removeCheck')}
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
    <span className="text-[12px] leading-snug text-text-3" title={t('editors:ce.effortInName')}>
      {t('editors:ce.effortInNameShort')}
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
                {profileText(key).name}
              </p>
              {compact ? null : (
                <p className="text-[12.5px] text-text-3">{profileText(key).about}</p>
              )}
            </div>
            <Input
              aria-label={t('editors:ce.modelOf', { profile: profileText(key).name })}
              list={`${id}-models`}
              className="font-mono text-[13px]"
              value={models[key].model}
              onChange={event => set(key, { ...models[key], model: event.target.value })}
            />
            {EFFORTS_BY_AGENT[provider].length > 0 ? (
              <Select
                aria-label={t('editors:ce.effortOf', { profile: profileText(key).name })}
                value={models[key].effort}
                onChange={event => {
                  const effort = event.target.value;
                  if (isEffort(effort)) set(key, { ...models[key], effort });
                }}>
                {efforts.map(effort => (
                  <option key={effort} value={effort}>
                    {effortText(effort)}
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
              aria-label={t('editors:ce.tag')}
              className="font-mono text-[13px]"
              value={rule.tag}
              onChange={event =>
                update(index, { ...rule, tag: event.target.value.replace(/[[\]\s]/g, '') })
              }
            />
            <Select
              aria-label={t('editors:ce.profile')}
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
              <option value="">{t('editors:ce.profileKeep')}</option>
              {MODEL_PROFILE_KEYS.map(key => (
                <option key={key} value={key}>
                  {t('editors:ce.profileOption', { profile: profileText(key).name })}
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
              {chain.every(agent => agent.provider === 'claude')
                ? t('editors:ce.browser')
                : t('editors:ce.browserClaudeOnly')}
            </label>
            <IconButton
              icon={Trash2}
              label={t('editors:ce.removeTag', { tag: rule.tag })}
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
              {t('editors:ce.tagModels', { profile: profileText(rule.profile ?? 'task').name })}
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
                      {position === 0
                        ? t('editors:ce.main')
                        : t('editors:ce.fallbackPosition', { number: position })}
                    </span>
                  </p>
                  <Input
                    aria-label={t('editors:ce.tagModel', {
                      tag: rule.tag,
                      agent: agentTitle(agent),
                    })}
                    list={`${id}-models-${agent.provider}`}
                    className="font-mono text-[13px]"
                    value={own?.model ?? ''}
                    placeholder={base.model}
                    onChange={event => setModel(index, rule, agent, { model: event.target.value })}
                  />
                  {efforts.length > 0 ? (
                    <Select
                      aria-label={t('editors:ce.tagEffort', {
                        tag: rule.tag,
                        agent: agentTitle(agent),
                      })}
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
                          {effortText(effort)}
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
            tagRules: [
              ...current.tagRules,
              { tag: t('editors:ce.newTag'), models: [], chrome: false },
            ],
          }))
        }>
        {t('editors:ce.addTag')}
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

const NUMBER_FIELD_KEYS: NumericLoopSetting[] = [
  'iterationTimeoutMin',
  'maxConsecutiveFails',
  'fixAttempts',
  'idlePauseMin',
  'failPauseSec',
  'limitProbeMin',
  'autoCompactTokens',
  'maxIterationsPerRun',
  'maxCostPerRunUsd',
  'maxSessionCostUsd',
  'costAlertFactor',
  'durationAlertFactor',
  'silenceAlertMin',
  'maxTaskRollbacks',
];

// Числовые поля цикла с подписями на языке интерфейса
function numberFields(): { key: NumericLoopSetting; label: string; hint: string; unit: string }[] {
  return NUMBER_FIELD_KEYS.map(key => ({
    key,
    label: t(`editors:number.${key}.label`),
    hint: t(`editors:number.${key}.hint`),
    unit: t(`editors:number.${key}.unit`),
  }));
}

// Дни недели с понедельника; подписи — короткие названия дней по языку интерфейса
const WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0].map(day => ({ day }));

function weekdayLabel(day: number): string {
  // 2024-01-07 — воскресенье: день недели day приходится на 7 + day января
  return new Intl.DateTimeFormat(intlTag(), { weekday: 'short' }).format(
    new Date(2024, 0, 7 + day),
  );
}

type NumberFieldSpec = ReturnType<typeof numberFields>[number];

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
        fields={numberFields().filter(field => BASIC_LIMITS.includes(field.key))}
      />
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-schedule`}
          checked={config.loop.schedule.enabled}
          onChange={value => set('schedule', { ...config.loop.schedule, enabled: value })}
          label={t('editors:ce.schedule')}
          description={t('editors:ce.scheduleAbout')}
        />
        {config.loop.schedule.enabled ? (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              {t('editors:ce.from')}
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
              {t('editors:ce.to')}
              <Input
                type="time"
                className="w-28 font-mono"
                value={config.loop.schedule.to}
                onChange={event =>
                  set('schedule', { ...config.loop.schedule, to: event.target.value })
                }
              />
            </label>
            <div className="flex gap-1" role="group" aria-label={t('editors:ce.weekdays')}>
              {WEEK_DAYS.map(({ day }) => {
                const label = weekdayLabel(day);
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
          label={t('editors:ce.power')}
          description={t('editors:ce.powerAbout')}
        />
      </div>
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-limit`}
          checked={config.loop.stopOnLimit}
          onChange={value => set('stopOnLimit', value)}
          label={t('editors:ce.stopOnLimit')}
          description={
            config.agent.fallbacks.length > 0
              ? t('editors:ce.stopOnLimitFallbacks')
              : t('editors:ce.stopOnLimitSingle')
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
        aria-label={t('editors:ce.docsScope')}>
        {(
          [
            {
              scope: 'auto',
              title: t('editors:ce.docsAuto.title'),
              about: t('editors:ce.docsAuto.about'),
            },
            {
              scope: 'listed',
              title: t('editors:ce.docsListed.title'),
              about: t('editors:ce.docsListed.about'),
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
        label={docs.scope === 'auto' ? t('editors:ce.requiredFiles') : t('editors:ce.files')}
        hint={t('editors:ce.docsFilesHint')}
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
                  aria-label={t('editors:ce.removeFile', { file })}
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
        label={t('editors:ce.optimize')}
        description={t('editors:ce.optimizeAbout')}
      />
      <Field
        label={t('editors:ce.docsCheck')}
        htmlFor={`${id}-every`}
        hint={every > 0 ? t('editors:ce.docsEvery', { count: every }) : t('editors:ce.docsNever')}>
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-text-2">{t('editors:ce.every')}</span>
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
          <span className="text-[13px] text-text-2">{t('editors:ce.tasksOff')}</span>
        </div>
      </Field>
    </div>
  );
}

function branchModeOptions(): { value: BranchMode; title: string; about: string }[] {
  return [
    {
      value: 'current',
      title: t('editors:branchMode.current.title'),
      about: t('editors:branchMode.current.about'),
    },
    {
      value: 'run',
      title: t('editors:branchMode.run.title'),
      about: t('editors:branchMode.run.about'),
    },
    {
      value: 'task',
      title: t('editors:branchMode.task.title'),
      about: t('editors:branchMode.task.about'),
    },
  ];
}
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
        <h3 className="text-[13.5px] font-semibold">{t('editors:ce.branchWhere')}</h3>
        <ChoiceCards
          label={t('editors:ce.branchWhere')}
          value={branchMode}
          options={branchModeOptions()}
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
          label={t('editors:ce.commitRules')}
          htmlFor={`${id}-commit-rules`}
          hint={t('editors:ce.commitRulesHint')}>
          <Textarea
            id={`${id}-commit-rules`}
            rows={5}
            maxLength={4000}
            placeholder={t('editors:ce.commitRulesPlaceholder')}
            value={git.commitRules}
            onChange={event => setGit('commitRules', event.target.value)}
          />
        </Field>
        {git.commitRules.trim() !== defaultCommitRules() ? (
          <button
            type="button"
            className={`self-start ${SUGGESTION_CLASS}`}
            onClick={() =>
              setGit(
                'commitRules',
                git.commitRules.trim()
                  ? `${defaultCommitRules()}\n${git.commitRules.trim()}`
                  : defaultCommitRules(),
              )
            }>
            + Conventional Commits
          </button>
        ) : null}
      </section>
      <section className="flex flex-col gap-4 border-t border-line pt-5">
        <h3 className="text-[13.5px] font-semibold">{t('editors:ce.pushMerge')}</h3>
        <Switch
          id={`${id}-push-branch`}
          checked={config.loop.pushBranch}
          onChange={value => set('pushBranch', value)}
          label={t('editors:ce.pushBranch')}
          description={t('editors:ce.pushBranchAbout')}
        />
        {config.loop.pushBranch && config.loop.branchMode === 'task' ? (
          <Field label={t('editors:ce.pushBranches')}>
            <ChoiceCards<PushBranchSet>
              label={t('editors:ce.pushBranches')}
              value={config.loop.pushBranches}
              options={PUSH_BRANCH_SETS.map(option => ({
                value: option,
                title: t(`editors:ce.pushSet.${option}.title`),
                about: t(`editors:ce.pushSet.${option}.about`),
              }))}
              onChange={value => set('pushBranches', value)}
            />
          </Field>
        ) : null}
        <Switch
          id={`${id}-agent-push`}
          checked={config.loop.agentPush}
          onChange={value => set('agentPush', value)}
          label={t('editors:ce.agentPush')}
          description={t('editors:ce.agentPushAbout')}
        />
        <Switch
          id={`${id}-agent-merge`}
          checked={config.loop.agentMerge}
          onChange={value => set('agentMerge', value)}
          label={t('editors:ce.agentMerge')}
          description={t('editors:ce.agentMergeAbout')}
        />
        <Switch
          id={`${id}-co-author`}
          checked={config.loop.coAuthor}
          onChange={value => set('coAuthor', value)}
          label={t('editors:ce.coAuthor')}
          description={t('editors:ce.coAuthorAbout')}
        />
        <Switch
          id={`${id}-trailer`}
          checked={config.loop.trailer}
          onChange={value => set('trailer', value)}
          label={t('editors:ce.trailer')}
          description={t('editors:ce.trailerAbout', { trailer: AUTOPILOT_TRAILER })}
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
    <Field label={t('editors:ce.branchPrefix')} htmlFor={`${id}-branch`}>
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
            <Trans
              t={t}
              i18nKey="editors:ce.examplePrefix"
              values={{ example }}
              components={{ code: <span className="font-mono text-text-2" /> }}
            />
          </>
        ) : (
          t('editors:ce.badPrefix')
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
        label={t('editors:ce.branchPattern')}
        hint={t('editors:ce.branchPatternHint')}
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
              <Trans
                t={t}
                i18nKey="editors:ce.example"
                values={{ example }}
                components={{ code: <span className="font-mono text-text-2" /> }}
              />
            </>
          ) : (
            t('editors:ce.badPattern')
          )}
        </p>
      </Field>
      <Field label={t('editors:ce.branchBase')} hint={t('editors:ce.branchBaseHint')}>
        <Select
          aria-label={t('editors:ce.branchBase')}
          className="max-w-[420px]"
          value={git.taskBranchBase}
          onChange={event => {
            const base = TASK_BRANCH_BASES.find(option => option === event.target.value);
            if (base) onBase(base);
          }}>
          <option value="stack">{t('editors:ce.branchStack')}</option>
          <option value="start">{t('editors:ce.branchStart')}</option>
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
        fields={numberFields().filter(field => !BASIC_LIMITS.includes(field.key))}
      />
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-sleep`}
          checked={config.loop.preventSleep}
          onChange={value => set('preventSleep', value)}
          label={t('editors:ce.noSleep')}
          description={t('editors:ce.noSleepAbout')}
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
      label={t('editors:ce.banned')}
      htmlFor={`${id}-banned`}
      hint={t('editors:ce.bannedHint')}
      error={
        invalid.length > 0 ? t('editors:ce.badPatterns', { patterns: invalid.join(', ') }) : null
      }>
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
        <p className="mb-2 text-[13px] font-medium">{t('editors:ce.env')}</p>
        <div className="flex flex-col gap-2">
          {env.map(([key, value], index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <Input
                aria-label={t('editors:ce.variable')}
                className="font-mono text-[12.5px]"
                value={key}
                onChange={event =>
                  setEnv(
                    env.map((entry, i) => (i === index ? [event.target.value, entry[1]] : entry)),
                  )
                }
              />
              <Input
                aria-label={t('editors:ce.value')}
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
                label={t('editors:ce.removeVariable')}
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
          {t('editors:ce.addVariable')}
        </Button>
      </div>
      <Field
        label={t('editors:ce.cliArgs')}
        hint={t('editors:ce.cliArgsHint')}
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
          label={focusLabel(kind)}
          description={focusPrompt(kind)}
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
        <p className="text-[12.5px] leading-relaxed text-text-3">{t('editors:ce.pmTasks')}</p>
      ) : author === 'human' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">{t('editors:ce.humanTasks')}</p>
      ) : null}
      <div
        className={`flex flex-col gap-4 rounded-lg border border-line bg-raised p-4 ${author === 'pm' ? 'opacity-50' : ''}`}>
        <Switch
          id={`${id}-enabled`}
          checked={review.enabled}
          onChange={value => set({ enabled: value })}
          label={t('editors:ce.backlogReview')}
          description={t('editors:ce.backlogReviewAbout', { model: config.models.summary.model })}
        />
        {review.enabled ? (
          <>
            <Switch
              id={`${id}-focus`}
              checked={review.checkFocus}
              onChange={value => set({ checkFocus: value })}
              label={t('editors:ce.reviewFocus')}
              description={
                focusRestricted ? t('editors:ce.reviewFocusOn') : t('editors:ce.reviewFocusAll')
              }
            />
            <Switch
              id={`${id}-blocked`}
              checked={review.checkBlocked}
              onChange={value => set({ checkBlocked: value })}
              label={t('editors:ce.reviewBlocked')}
              description={t('editors:ce.reviewBlockedAbout')}
            />
          </>
        ) : null}
      </div>
      {review.enabled && author !== 'pm' ? (
        <>
          <Field label={t('editors:ce.rejected')} htmlFor={`${id}-action`}>
            <Select
              id={`${id}-action`}
              className="max-w-[420px]"
              value={review.action}
              onChange={event => set({ action: event.target.value === 'flag' ? 'flag' : 'block' })}>
              <option value="block">{t('editors:ce.rejectBlock')}</option>
              <option value="flag">{t('editors:ce.rejectFlag')}</option>
            </Select>
          </Field>
          <Field
            label={t('editors:ce.ownRules')}
            hint={t('editors:ce.ownRulesHint')}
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
  inheritedLabel = t('editors:ce.asPlanning'),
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
                  {index === 0 ? firstLabel : t('editors:ce.ifLimit')}
                </p>
              </div>
              <Input
                aria-label={t('editors:ce.roleModel', { role, agent: agentTitle(entry.setup) })}
                className="font-mono text-[13px]"
                value={own?.model ?? ''}
                placeholder={`${entry.model} — ${inherited.some(item => item.agent === agentKey(entry.setup)) ? inheritedLabel : t('editors:ce.asPlanning')}`}
                onChange={event => setModel(entry.setup, { model: event.target.value })}
              />
              <Select
                aria-label={t('editors:ce.roleEffort', { role, agent: agentTitle(entry.setup) })}
                value={entry.effort}
                onChange={event => {
                  const effort = event.target.value;
                  if (isEffort(effort))
                    setModel(entry.setup, { model: own?.model ?? entry.model, effort });
                }}>
                {EFFORTS_BY_AGENT[entry.setup.provider].map(effort => (
                  <option key={effort} value={effort}>
                    {effortText(effort)}
                  </option>
                ))}
              </Select>
            </div>
          );
        })}
      </div>
      <p className="text-[12.5px] text-text-3">
        {t('editors:ce.now')}{' '}
        {queue
          .map(entry => `${agentTitle(entry.setup)} (${entry.model}, ${effortText(entry.effort)})`)
          .join(t('editors:ce.onLimit'))}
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
          label={t('editors:ce.autoReview')}
          description={t('editors:ce.autoReviewAbout', { count: review.everyIterations })}
        />
        {review.enabled ? (
          <Field
            label={t('editors:ce.howOften')}
            hint={t('editors:ce.howOftenHint')}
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
          <Trans
            t={t}
            i18nKey="editors:ce.reviewWhat"
            components={{ b: <span className="font-medium text-text" /> }}
          />
        </p>
        <p>
          <Trans
            t={t}
            i18nKey="editors:ce.reviewNext"
            components={{ b: <span className="font-medium text-text" /> }}
          />
        </p>
      </div>
      <Field
        label={t('editors:ce.firstReviewer')}
        hint={chain.length > 1 ? t('editors:ce.reviewersQueue') : t('editors:ce.reviewersSingle')}
        htmlFor={`${id}-reviewer`}>
        <Select
          id={`${id}-reviewer`}
          className="max-w-[420px]"
          value={review.reviewer}
          onChange={event => set({ reviewer: event.target.value })}>
          <option value={REVIEWER_AUTO}>
            {t('editors:ce.autoReviewer')}
            {autoFirst ? t('editors:ce.autoNow', { agent: agentTitle(autoFirst) }) : ''}
          </option>
          {chain.map((setup, index) => (
            <option key={agentKey(setup)} value={agentKey(setup)}>
              {agentTitle(setup)}
              {index === 0
                ? t('editors:ce.mainAgent')
                : t('editors:ce.fallbackNumber', { number: index })}
            </option>
          ))}
        </Select>
      </Field>
      <QueueModelsEditor
        config={config}
        models={review.models}
        title={t('editors:ce.reviewModels')}
        role={t('editors:ce.reviewRole')}
        firstLabel={t('editors:ce.reviewFirst')}
        onChange={models => set({ models })}
      />
      <Field
        label={t('editors:ce.findingTasks')}
        hint={t('editors:ce.findingTasksHint')}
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
              {severityLabel(severity)}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={t('editors:ce.reviewRules')}
        hint={t('editors:ce.reviewRulesHint')}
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
function subagentTemplates(): Subagent[] {
  return [
    {
      name: 'reviewer',
      description: t('editors:subagentTemplate.reviewer.description'),
      prompt: t('editors:subagentTemplate.reviewer.prompt'),
      tools: ['Read', 'Grep', 'Glob', 'Bash'],
      models: [],
    },
    {
      name: 'explorer',
      description: t('editors:subagentTemplate.explorer.description'),
      prompt: t('editors:subagentTemplate.explorer.prompt'),
      tools: ['Read', 'Grep', 'Glob'],
      models: [],
    },
  ];
}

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
  const unused = subagentTemplates().filter(
    template => !config.subagents.some(item => item.name === template.name),
  );
  return (
    <div className="flex flex-col gap-3">
      {config.subagents.map((subagent, index) => (
        <div
          key={index}
          className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
          <div className="grid grid-cols-[200px_minmax(0,1fr)_auto] items-start gap-3">
            <Field
              label={t('editors:ce.name')}
              htmlFor={`${id}-${index}-name`}
              hint={t('editors:ce.latin')}>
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
              label={t('editors:ce.when')}
              htmlFor={`${id}-${index}-description`}
              hint={t('editors:ce.whenHint')}>
              <Input
                id={`${id}-${index}-description`}
                value={subagent.description}
                onChange={event => update(index, { description: event.target.value })}
              />
            </Field>
            <IconButton
              icon={Trash2}
              label={t('editors:ce.removeSubagent', { name: subagent.name })}
              className="mt-7 hover:text-fail"
              onClick={() =>
                patch(current => ({
                  ...current,
                  subagents: current.subagents.filter((_, i) => i !== index),
                }))
              }
            />
          </div>
          <Field label={t('editors:ce.prompt')} htmlFor={`${id}-${index}-prompt`}>
            <Textarea
              id={`${id}-${index}-prompt`}
              rows={3}
              value={subagent.prompt}
              onChange={event => update(index, { prompt: event.target.value })}
            />
          </Field>
          <Field
            label={t('editors:ce.tools')}
            htmlFor={`${id}-${index}-tools`}
            hint={t('editors:ce.toolsHint')}>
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
            <p className="text-[12.5px] text-text-3">{t('editors:ce.subagentModels')}</p>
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
                      {position === 0
                        ? t('editors:ce.main')
                        : t('editors:ce.fallbackPosition', { number: position })}
                      {native ? '' : t('editors:ce.promptRole')}
                    </span>
                  </p>
                  {native ? (
                    <Input
                      aria-label={t('editors:ce.subagentModel', {
                        name: subagent.name,
                        agent: agentTitle(agent),
                      })}
                      list={`${id}-models`}
                      className="font-mono text-[13px]"
                      value={own?.model ?? ''}
                      placeholder={t('editors:ce.asSession')}
                      onChange={event => {
                        const model = event.target.value;
                        const others = subagent.models.filter(item => item.agent !== key);
                        update(index, {
                          models: model.trim() ? [...others, { agent: key, model }] : others,
                        });
                      }}
                    />
                  ) : (
                    <span className="text-[12px] text-text-3">{t('editors:ce.noNative')}</span>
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
          {t('editors:ce.addSubagent')}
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
      <p className="text-[12.5px] leading-relaxed text-text-3">{t('editors:ce.protectedAbout')}</p>
      {items.map((item, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_220px_auto] items-center gap-3">
          <Input
            aria-label={t('editors:ce.pathN', { number: index + 1 })}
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
            aria-label={t('editors:ce.banFor', { pattern: item.pattern })}
            value={item.access}
            onChange={event => {
              const access = event.target.value === 'all' ? 'all' : 'write';
              set(items.map((other, i) => (i === index ? { ...other, access } : other)));
            }}>
            <option value="write">{t('editors:ce.noWrite')}</option>
            <option value="all">{t('editors:ce.noAccess')}</option>
          </Select>
          <IconButton
            icon={Trash2}
            label={t('editors:ce.removeBan', { pattern: item.pattern })}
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
          {t('editors:ce.addPath')}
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
      <p className="text-[12px] text-text-3">{t('editors:ce.protectedHint')}</p>
    </div>
  );
}

// Память цикла: порог, после которого старшие записи decisions.md и analysis.md уходят в архив
export function MemoryEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const limit = config.memory.compactTokens;
  return (
    <Field
      label={t('editors:ce.archive')}
      htmlFor={`${id}-compact`}
      hint={
        limit > 0
          ? t('editors:ce.archiveOn', { limit: limit.toLocaleString(intlTag()) })
          : t('editors:ce.archiveOff')
      }>
      <div className="flex items-center gap-2">
        <span className="text-[13px] text-text-2">{t('editors:ce.fromLimit')}</span>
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
        <span className="text-[13px] text-text-2">{t('editors:ce.tokensOff')}</span>
      </div>
    </Field>
  );
}
