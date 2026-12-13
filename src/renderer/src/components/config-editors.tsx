import { useId, useState } from 'react';
import { ArrowDown, ArrowUp, FolderPlus, Plus, Trash2 } from 'lucide-react';
import { AGENT_PROVIDERS, agentChain, EFFORTS, LIMIT_RETURN_MODES, isValidPattern, MODEL_PROFILE_KEYS, primaryAgent, TASK_FOCUS_KINDS, TASK_FOCUS_LABELS } from '@shared/project-config';
import type { AgentProvider, Check, CheckKind, CustomAgent, Effort, FallbackAgent, LoopSettings, ModelProfile, ModelProfileKey, ModelProfiles, ProjectConfig, RepoConfig, TagRule, TaskFocusKind, BacklogReviewSettings } from '@shared/project-config';
import { call } from '../lib/api';
import { Button, Field, IconButton, Input, Select, Switch, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

export const PROFILE_TEXT: Record<ModelProfileKey, { name: string; about: string }> = {
  task: { name: 'Задача', about: 'Основная работа над задачей из бэклога' },
  simple: { name: 'Простая задача', about: 'Задачи с меткой, которая назначает этот профиль' },
  plan: { name: 'Планирование', about: 'Когда открытых задач нет и агент пишет новые' },
  fix: { name: 'Починка', about: 'Короткая сессия после красной проверки' },
  summary: { name: 'Отчёт', about: 'Пересказ отчёта по кнопке: один короткий ответ, хватит самой дешёвой модели' },
};

// Подсказки моделей по агентам; поле свободное — подойдёт любое имя, которое понимает CLI
const MODEL_SUGGESTIONS: Record<AgentProvider, string[]> = {
  claude: ['opus', 'sonnet', 'haiku', 'fable', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-1'],
  codex: ['gpt-5-codex', 'gpt-5', 'o4-mini'],
  custom: [],
};

export const AGENT_TEXT: Record<AgentProvider, { name: string; about: string }> = {
  claude: { name: 'Claude Code', about: 'CLI claude: поток событий, расход, браузер для задач с меткой' },
  codex: { name: 'Codex', about: 'CLI codex от OpenAI: поток событий и ходы, расход не сообщает' },
  custom: { name: 'Свой CLI', about: 'Любая команда: промпт на stdin, ответ на stdout' },
};

// Модели по умолчанию при смене агента: у каждого свои имена
const DEFAULT_MODELS_BY_AGENT: Record<Exclude<AgentProvider, 'custom'>, ModelProfiles> = {
  claude: {
    task: { model: 'opus', effort: 'low' },
    simple: { model: 'sonnet', effort: 'medium' },
    plan: { model: 'sonnet', effort: 'medium' },
    fix: { model: 'sonnet', effort: 'medium' },
    summary: { model: 'haiku', effort: 'low' },
  },
  codex: {
    task: { model: 'gpt-5-codex', effort: 'medium' },
    simple: { model: 'gpt-5-codex', effort: 'low' },
    plan: { model: 'gpt-5-codex', effort: 'medium' },
    fix: { model: 'gpt-5-codex', effort: 'low' },
    summary: { model: 'gpt-5-codex', effort: 'low' },
  },
};

// Модели по умолчанию для агента; у своего CLI их нет — остаются текущие
export function defaultModelsFor(provider: AgentProvider, current: ModelProfiles): ModelProfiles {
  return provider === 'custom' ? current : DEFAULT_MODELS_BY_AGENT[provider];
}

// Свой CLI: команда и аргументы с подстановками; общий для основного и запасных агентов
function CustomAgentFields({ custom, onChange }: { custom: CustomAgent; onChange: (custom: CustomAgent) => void }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-3">
      <Field label="Команда" htmlFor={`${id}-command`} hint="Имя в PATH или полный путь">
        <Input id={`${id}-command`} className="font-mono text-[13px]" value={custom.command} placeholder="aider" onChange={(event) => onChange({ ...custom, command: event.target.value })} />
      </Field>
      <Field label="Аргументы" htmlFor={`${id}-args`} hint="Через пробел; подстановки {model}, {effort}, {cwd}. Промпт придёт на stdin">
        <Input
          id={`${id}-args`}
          className="font-mono text-[13px]"
          value={custom.args.join(' ')}
          placeholder="--model {model} --yes"
          onChange={(event) => onChange({ ...custom, args: event.target.value.split(/\s+/).filter(Boolean) })}
        />
      </Field>
    </div>
  );
}

const NEW_CUSTOM_AGENT: CustomAgent = { command: '', args: ['{model}'] };

// Запасной агент на месте основного и наоборот: каждый уносит свои модели, команду и аргументы
function swapWithPrimary(config: ProjectConfig, index: number): ProjectConfig {
  const fallback = config.agent.fallbacks[index];
  if (!fallback) return config;
  const primary = primaryAgent(config);
  return {
    ...config,
    models: fallback.models,
    docs: { ...config.docs, file: docsFileFor(fallback.provider, config.docs.file) },
    agent: {
      ...config.agent,
      provider: fallback.provider,
      custom: fallback.custom ?? config.agent.custom,
      extraArgs: fallback.extraArgs,
      fallbacks: config.agent.fallbacks.map((item, position) => (position === index ? { ...primary, custom: primary.provider === 'custom' ? primary.custom : null } : item)),
    },
  };
}

// Встроенный CLI в очереди один раз; своих CLI с разными командами может быть несколько
function providerTaken(config: ProjectConfig, provider: AgentProvider, except: number): boolean {
  if (provider === 'custom') return false;
  return provider === config.agent.provider || config.agent.fallbacks.some((item, position) => position !== except && item.provider === provider);
}

function freshFallback(provider: AgentProvider, current: ModelProfiles): FallbackAgent {
  return { provider, custom: provider === 'custom' ? NEW_CUSTOM_AGENT : null, models: defaultModelsFor(provider, current), extraArgs: [] };
}

// Очередь запасных агентов: при лимите сессия сразу переходит к следующему агенту без лимита, а не ждёт сброса
function FallbackQueue({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const fallbacks = config.agent.fallbacks;
  const setFallbacks = (change: (fallbacks: FallbackAgent[]) => FallbackAgent[]): void =>
    patch((current) => ({ ...current, agent: { ...current.agent, fallbacks: change(current.agent.fallbacks) } }));
  const update = (index: number, next: FallbackAgent): void => setFallbacks((items) => items.map((item, position) => (position === index ? next : item)));
  const move = (index: number, by: number): void =>
    setFallbacks((items) => {
      const target = index + by;
      const moved = items[index];
      const other = items[target];
      if (!moved || !other) return items;
      return items.map((item, position) => (position === index ? other : position === target ? moved : item));
    });
  const add = (): void => {
    const provider = AGENT_PROVIDERS.find((option) => !providerTaken(config, option, -1)) ?? 'custom';
    setFallbacks((items) => [...items, freshFallback(provider, config.models)]);
  };
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13.5px] font-medium">Запасные агенты при лимите</p>
        <p className="text-[12.5px] text-text-3">Кончилась подписка — сессия продолжается следующим агентом очереди с моделью того же профиля, пока лимит не сбросится</p>
      </div>
      {fallbacks.map((fallback, index) => (
        <div key={index} className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
          <div className="flex items-center gap-3">
            <span className="w-24 text-[13px] font-medium text-text-2">Запасной {index + 1}</span>
            <Select
              aria-label={`Запасной агент ${index + 1}`}
              className="max-w-[200px]"
              value={fallback.provider}
              onChange={(event) => {
                const provider = AGENT_PROVIDERS.find((option) => option === event.target.value);
                if (provider) update(index, freshFallback(provider, fallback.models));
              }}
            >
              {AGENT_PROVIDERS.filter((provider) => provider === fallback.provider || !providerTaken(config, provider, index)).map((provider) => (
                <option key={provider} value={provider}>
                  {AGENT_TEXT[provider].name}
                </option>
              ))}
            </Select>
            <div className="ml-auto flex items-center gap-1">
              <Button size="sm" variant="ghost" onClick={() => patch((current) => swapWithPrimary(current, index))}>
                Сделать основным
              </Button>
              <IconButton icon={ArrowUp} label="Раньше в очереди" disabled={index === 0} onClick={() => move(index, -1)} />
              <IconButton icon={ArrowDown} label="Позже в очереди" disabled={index === fallbacks.length - 1} onClick={() => move(index, 1)} />
              <IconButton icon={Trash2} label={`Убрать запасного ${index + 1}`} className="hover:text-fail" onClick={() => setFallbacks((items) => items.filter((_, position) => position !== index))} />
            </div>
          </div>
          {fallback.provider === 'custom' ? <CustomAgentFields custom={fallback.custom ?? NEW_CUSTOM_AGENT} onChange={(custom) => update(index, { ...fallback, custom })} /> : null}
          <ModelRows provider={fallback.provider} models={fallback.models} onChange={(models) => update(index, { ...fallback, models })} compact />
          <Field label="Дополнительные аргументы" hint="Через пробел, только этому агенту: флаги одного CLI другой не поймёт">
            <Input
              aria-label={`Аргументы запасного ${index + 1}`}
              className="font-mono text-[13px]"
              value={fallback.extraArgs.join(' ')}
              onChange={(event) => update(index, { ...fallback, extraArgs: event.target.value.split(/\s+/).filter(Boolean) })}
            />
          </Field>
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} className="self-start" onClick={add}>
        Добавить запасного агента
      </Button>
      {fallbacks.length > 0 ? (
        <Field label="Возврат к агенту после лимита" hint="Что делать с агентом, который упёрся в лимит, пока работу ведёт следующий">
          <Select
            aria-label="Возврат к агенту после лимита"
            className="max-w-[420px]"
            value={config.loop.limitReturn}
            onChange={(event) => {
              const mode = LIMIT_RETURN_MODES.find((option) => option === event.target.value);
              if (mode) patch((current) => ({ ...current, loop: { ...current.loop, limitReturn: mode } }));
            }}
          >
            <option value="probe">Пробовать снова каждые {config.loop.limitProbeMin} мин</option>
            <option value="stay">Не возвращаться до конца запуска</option>
          </Select>
        </Field>
      ) : null}
    </div>
  );
}

// Файл документа, который агент читает сам: CLAUDE.md у Claude Code, AGENTS.md у Codex. Свой файл человека не трогаем
const AGENT_DOCS_FILES = ['CLAUDE.md', 'AGENTS.md'];
function docsFileFor(provider: AgentProvider, current: string): string {
  if (!AGENT_DOCS_FILES.includes(current) || provider === 'custom') return current;
  return provider === 'claude' ? 'CLAUDE.md' : 'AGENTS.md';
}

export function AgentPicker({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  // Агент, уже стоящий в очереди запасных, меняется местами с основным и уносит свои модели
  const choose = (provider: AgentProvider): void =>
    patch((current) => {
      if (current.agent.provider === provider) return current;
      const queued = provider === 'custom' ? -1 : current.agent.fallbacks.findIndex((item) => item.provider === provider);
      if (queued >= 0) return swapWithPrimary(current, queued);
      return {
        ...current,
        models: defaultModelsFor(provider, current.models),
        docs: { ...current.docs, file: docsFileFor(provider, current.docs.file) },
        agent: { ...current.agent, provider, custom: provider === 'custom' ? (current.agent.custom ?? NEW_CUSTOM_AGENT) : current.agent.custom },
      };
    });
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Агент">
        {AGENT_PROVIDERS.map((provider) => (
          <button
            key={provider}
            type="button"
            role="radio"
            aria-checked={config.agent.provider === provider}
            onClick={() => choose(provider)}
            className="flex flex-col gap-1 rounded-lg border border-line bg-raised px-4 py-3 text-left transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:bg-ink-soft"
          >
            <span className="text-[13.5px] font-semibold">{AGENT_TEXT[provider].name}</span>
            <span className="text-[12px] leading-snug text-text-3">{AGENT_TEXT[provider].about}</span>
          </button>
        ))}
      </div>
      {config.agent.provider === 'custom' ? (
        <CustomAgentFields
          custom={config.agent.custom ?? NEW_CUSTOM_AGENT}
          onChange={(custom) => patch((current) => ({ ...current, agent: { ...current.agent, custom } }))}
        />
      ) : null}
      <FallbackQueue config={config} patch={patch} />
    </div>
  );
}

const EFFORT_TEXT: Record<Effort, string> = { low: 'низкое', medium: 'среднее', high: 'высокое', xhigh: 'очень высокое', max: 'максимальное' };

function isEffort(value: string): value is Effort {
  return EFFORTS.some((effort) => effort === value);
}

function isProfile(value: string): value is ModelProfileKey {
  return MODEL_PROFILE_KEYS.some((key) => key === value);
}

const CHECK_KINDS: { kind: CheckKind; label: string }[] = [
  { kind: 'command', label: 'Команда' },
  { kind: 'ratchet', label: 'Планка ошибок' },
  { kind: 'progressive', label: 'По изменённым файлам' },
];

function isCheckKind(value: string): value is CheckKind {
  return CHECK_KINDS.some((option) => option.kind === value);
}

export function GeneralEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-5">
      <Field label="Название" htmlFor={`${id}-name`}>
        <Input id={`${id}-name`} value={config.name} onChange={(event) => patch((current) => ({ ...current, name: event.target.value }))} />
      </Field>
      <Field label="Идея проекта" htmlFor={`${id}-idea`} hint="Что строим и для кого. Попадает в промпт как {{idea}}: агент опирается на это при планировании.">
        <Textarea id={`${id}-idea`} rows={5} value={config.idea} onChange={(event) => patch((current) => ({ ...current, idea: event.target.value }))} />
      </Field>
      <Field label="Цели и планка качества" htmlFor={`${id}-goals`} hint="Куда двигаемся и что считается готовым. Подстановка {{goals}}.">
        <Textarea id={`${id}-goals`} rows={5} value={config.goals} onChange={(event) => patch((current) => ({ ...current, goals: event.target.value }))} />
      </Field>
      <Field label="Рабочая папка агента" htmlFor={`${id}-work`} hint="Где запускается сессия; остальные репозитории подключаются к ней.">
        <Select id={`${id}-work`} value={config.workDir} onChange={(event) => patch((current) => ({ ...current, workDir: event.target.value }))}>
          {[...new Set(['.', ...config.repos.map((repo) => repo.path)])].map((path) => (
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
      return { kind, name, fullCommand: 'npx eslint . --max-warnings 0', changedCommand: 'npx eslint --max-warnings 0', globs: ['*.ts', '*.tsx'] };
  }
}

export function ReposEditor({ config, patch, rootDir }: { config: ProjectConfig; patch: Patch; rootDir: string }) {
  const updateRepo = (index: number, change: (repo: RepoConfig) => RepoConfig): void =>
    patch((current) => ({ ...current, repos: current.repos.map((repo, i) => (i === index ? change(repo) : repo)) }));

  const addRepo = async (): Promise<void> => {
    const folder = await call('app.pickFolder', { title: 'Папка репозитория внутри проекта' });
    if (!folder) return;
    const inspection = await call('projects.inspectFolder', { path: folder });
    const detected = inspection.repos[0];
    const path = folder.startsWith(`${rootDir}/`) ? folder.slice(rootDir.length + 1) : folder === rootDir ? '.' : null;
    if (!path) return;
    patch((current) => ({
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
          onChange={(change) => updateRepo(index, change)}
          onRemove={() => patch((current) => ({ ...current, repos: current.repos.filter((_, i) => i !== index) }))}
        />
      ))}
      <Button icon={FolderPlus} className="self-start" onClick={() => void addRepo()}>
        Добавить репозиторий
      </Button>
    </div>
  );
}

function RepoCard({ repo, canRemove, onChange, onRemove }: { repo: RepoConfig; canRemove: boolean; onChange: (change: (repo: RepoConfig) => RepoConfig) => void; onRemove: () => void }) {
  const id = useId();
  const updateCheck = (index: number, check: Check): void => onChange((current) => ({ ...current, checks: current.checks.map((item, i) => (i === index ? check : item)) }));
  return (
    <fieldset className="rounded-lg border border-line bg-raised p-4 shadow-card">
      <legend className="sr-only">Репозиторий {repo.name}</legend>
      <div className="grid grid-cols-[1fr_1.4fr_auto_auto] items-end gap-3">
        <Field label="Имя" htmlFor={`${id}-name`}>
          <Input id={`${id}-name`} value={repo.name} onChange={(event) => onChange((current) => ({ ...current, name: event.target.value }))} />
        </Field>
        <Field label="Путь от корня" htmlFor={`${id}-path`}>
          <Input id={`${id}-path`} className="font-mono text-[13px]" value={repo.path} onChange={(event) => onChange((current) => ({ ...current, path: event.target.value }))} />
        </Field>
        <Field label="Роль" htmlFor={`${id}-kind`}>
          <Select id={`${id}-kind`} value={repo.kind} onChange={(event) => onChange((current) => ({ ...current, kind: event.target.value === 'lib' ? 'lib' : 'app' }))}>
            <option value="app">приложение</option>
            <option value="lib">библиотека</option>
          </Select>
        </Field>
        <IconButton icon={Trash2} label={`Убрать ${repo.name}`} disabled={!canRemove} className="mb-0.5 hover:text-fail" onClick={onRemove} />
      </div>
      {repo.kind === 'lib' ? (
        <div className="mt-3">
          <Field label="Пересборка после отката" htmlFor={`${id}-rebuild`} hint="Сборка библиотеки не в git: после отката её пересобирают, чтобы потребители не видели откатенные типы.">
            <Input
              id={`${id}-rebuild`}
              className="font-mono text-[13px]"
              value={repo.rebuildCommand ?? ''}
              placeholder="npm run -s build"
              onChange={(event) => onChange((current) => ({ ...current, rebuildCommand: event.target.value }))}
            />
          </Field>
        </div>
      ) : null}
      <div className="mt-4">
        <p className="mb-2 text-[13px] font-medium">Проверки после итерации</p>
        {repo.checks.length === 0 ? <p className="mb-2 text-[12.5px] text-text-3">Без проверок цикл примет любой коммит в этом репозитории.</p> : null}
        <ol className="flex flex-col gap-2">
          {repo.checks.map((check, index) => (
            <li key={index}>
              <CheckRow check={check} onChange={(next) => updateCheck(index, next)} onRemove={() => onChange((current) => ({ ...current, checks: current.checks.filter((_, i) => i !== index) }))} />
            </li>
          ))}
        </ol>
        <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => onChange((current) => ({ ...current, checks: [...current.checks, blankCheck('command', `проверка ${current.checks.length + 1}`)] }))}>
          Добавить проверку
        </Button>
      </div>
    </fieldset>
  );
}

function CheckRow({ check, onChange, onRemove }: { check: Check; onChange: (check: Check) => void; onRemove: () => void }) {
  return (
    <div className="grid grid-cols-[150px_120px_minmax(0,1fr)_auto] items-start gap-2 rounded-md bg-sunken p-2">
      <Select
        aria-label="Вид проверки"
        value={check.kind}
        onChange={(event) => {
          if (isCheckKind(event.target.value)) onChange(blankCheck(event.target.value, check.name));
        }}
      >
        {CHECK_KINDS.map((option) => (
          <option key={option.kind} value={option.kind}>
            {option.label}
          </option>
        ))}
      </Select>
      <Input aria-label="Название проверки" value={check.name} onChange={(event) => onChange({ ...check, name: event.target.value })} />
      <div className="flex min-w-0 flex-col gap-2">
        {check.kind === 'command' ? (
          <Input aria-label="Команда" className="font-mono text-[12.5px]" placeholder="npx tsc --noEmit" value={check.command} onChange={(event) => onChange({ ...check, command: event.target.value })} />
        ) : null}
        {check.kind === 'ratchet' ? (
          <>
            <Input aria-label="Команда" className="font-mono text-[12.5px]" value={check.command} onChange={(event) => onChange({ ...check, command: event.target.value })} />
            <Input aria-label="Шаблон ошибки" className="font-mono text-[12.5px]" value={check.countPattern} onChange={(event) => onChange({ ...check, countPattern: event.target.value })} />
            <p className="text-[12px] text-text-3">Число совпадений шаблона в выводе не должно расти; после удачной итерации планка опускается.</p>
          </>
        ) : null}
        {check.kind === 'progressive' ? (
          <>
            <Input aria-label="Команда целиком" className="font-mono text-[12.5px]" value={check.fullCommand} onChange={(event) => onChange({ ...check, fullCommand: event.target.value })} />
            <Input aria-label="Команда для файлов" className="font-mono text-[12.5px]" value={check.changedCommand} onChange={(event) => onChange({ ...check, changedCommand: event.target.value })} />
            <Input
              aria-label="Маски файлов"
              className="font-mono text-[12.5px]"
              value={check.globs.join(' ')}
              onChange={(event) => onChange({ ...check, globs: event.target.value.split(/\s+/).filter(Boolean) })}
            />
            <p className="text-[12px] text-text-3">Пока полная команда красная, проверяются только файлы итерации по маскам; став зелёной, она проверяется целиком.</p>
          </>
        ) : null}
      </div>
      <IconButton icon={Trash2} label="Убрать проверку" className="hover:text-fail" onClick={onRemove} />
    </div>
  );
}

// У Codex нет усилия выше high: лишние уровни он свёл бы к high, поэтому их нет и в списке
const EFFORTS_BY_AGENT: Record<AgentProvider, readonly Effort[]> = { claude: EFFORTS, codex: ['low', 'medium', 'high'], custom: EFFORTS };

// Модели по профилям одного агента: основного или запасного
function ModelRows({ provider, models, onChange, compact = false }: { provider: AgentProvider; models: ModelProfiles; onChange: (models: ModelProfiles) => void; compact?: boolean }) {
  const id = useId();
  const set = (key: ModelProfileKey, profile: ModelProfile): void => onChange({ ...models, [key]: profile });
  return (
    <div className={compact ? 'flex flex-col gap-1.5' : 'flex flex-col gap-3'}>
      <datalist id={`${id}-models`}>
        {MODEL_SUGGESTIONS[provider].map((model) => (
          <option key={model} value={model} />
        ))}
      </datalist>
      {MODEL_PROFILE_KEYS.map((key) => {
        const efforts = EFFORTS_BY_AGENT[provider].includes(models[key].effort) ? EFFORTS_BY_AGENT[provider] : [...EFFORTS_BY_AGENT[provider], models[key].effort];
        return (
          <div
            key={key}
            className={
              compact
                ? 'grid grid-cols-[minmax(0,1fr)_200px_170px] items-center gap-3'
                : 'grid grid-cols-[minmax(0,1fr)_200px_170px] items-center gap-3 rounded-lg border border-line bg-raised px-4 py-3'
            }
          >
            <div>
              <p className={compact ? 'text-[13px] text-text-2' : 'text-[13.5px] font-medium'}>{PROFILE_TEXT[key].name}</p>
              {compact ? null : <p className="text-[12.5px] text-text-3">{PROFILE_TEXT[key].about}</p>}
            </div>
            <Input
              aria-label={`Модель: ${PROFILE_TEXT[key].name}`}
              list={`${id}-models`}
              className="font-mono text-[13px]"
              value={models[key].model}
              onChange={(event) => set(key, { ...models[key], model: event.target.value })}
            />
            <Select
              aria-label={`Усилие: ${PROFILE_TEXT[key].name}`}
              value={models[key].effort}
              onChange={(event) => {
                const effort = event.target.value;
                if (isEffort(effort)) set(key, { ...models[key], effort });
              }}
            >
              {efforts.map((effort) => (
                <option key={effort} value={effort}>
                  {EFFORT_TEXT[effort]}
                </option>
              ))}
            </Select>
          </div>
        );
      })}
    </div>
  );
}

// Модели основного агента; у запасных свои — в очереди на шаге агента
export function ModelsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  return <ModelRows provider={config.agent.provider} models={config.models} onChange={(models) => patch((current) => ({ ...current, models }))} />;
}

export function TagRulesEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const update = (index: number, rule: TagRule): void => patch((current) => ({ ...current, tagRules: current.tagRules.map((item, i) => (i === index ? rule : item)) }));
  return (
    <div className="flex flex-col gap-2">
      {config.tagRules.map((rule, index) => (
        <div key={index} className="grid grid-cols-[160px_minmax(0,1fr)_auto_auto] items-center gap-3 rounded-lg border border-line bg-raised px-4 py-2.5">
          <Input aria-label="Метка" className="font-mono text-[13px]" value={rule.tag} onChange={(event) => update(index, { ...rule, tag: event.target.value.replace(/[[\]\s]/g, '') })} />
          <Select
            aria-label="Профиль модели"
            value={rule.profile ?? ''}
            onChange={(event) => {
              const value = event.target.value;
              update(index, isProfile(value) ? { ...rule, profile: value } : { tag: rule.tag, chrome: rule.chrome });
            }}
          >
            <option value="">модель задачи не меняется</option>
            {MODEL_PROFILE_KEYS.map((key) => (
              <option key={key} value={key}>
                профиль «{PROFILE_TEXT[key].name}»
              </option>
            ))}
          </Select>
          <label className="flex items-center gap-2 text-[13px] text-text-2">
            <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={rule.chrome} onChange={(event) => update(index, { ...rule, chrome: event.target.checked })} />
            браузер{agentChain(config).every((agent) => agent.provider === 'claude') ? '' : ' (только у Claude)'}
          </label>
          <IconButton icon={Trash2} label={`Убрать метку ${rule.tag}`} className="hover:text-fail" onClick={() => patch((current) => ({ ...current, tagRules: current.tagRules.filter((_, i) => i !== index) }))} />
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} className="self-start" onClick={() => patch((current) => ({ ...current, tagRules: [...current.tagRules, { tag: 'метка', chrome: false }] }))}>
        Добавить метку
      </Button>
    </div>
  );
}

type NumericLoopSetting = { [K in keyof LoopSettings]: LoopSettings[K] extends number ? K : never }[keyof LoopSettings];

const NUMBER_FIELDS: { key: NumericLoopSetting; label: string; hint: string; unit: string }[] = [
  { key: 'iterationTimeoutMin', label: 'Таймаут сессии', hint: 'Сессия дольше этого прерывается', unit: 'мин' },
  { key: 'maxConsecutiveFails', label: 'Неудач подряд до остановки', hint: 'Откаты и пустые итерации', unit: 'шт' },
  { key: 'fixAttempts', label: 'Попыток починки', hint: 'Коротких сессий после красной проверки', unit: 'шт' },
  { key: 'idlePauseMin', label: 'Пауза после пустой итерации', hint: 'Обычно лимит или ошибка запуска', unit: 'мин' },
  { key: 'failPauseSec', label: 'Пауза после отката', hint: 'Перед следующей попыткой', unit: 'сек' },
  { key: 'limitProbeMin', label: 'Проверка лимита', hint: 'Как часто спрашивать модель, сброшен ли лимит', unit: 'мин' },
  { key: 'autoCompactTokens', label: 'Сжатие контекста', hint: 'Окно, после которого CLI сжимает разговор', unit: 'токенов' },
  { key: 'maxIterationsPerRun', label: 'Лимит итераций запуска', hint: 'Дойдя до него, цикл остановится сам; 0 — без лимита', unit: 'шт' },
  { key: 'maxCostPerRunUsd', label: 'Лимит расхода запуска', hint: 'Сумма по отчётам CLI; 0 — без лимита', unit: '$' },
  { key: 'maxSessionCostUsd', label: 'Потолок одной сессии', hint: 'Claude Code останавливает сессию сам; 0 — без потолка', unit: '$' },
  { key: 'costAlertFactor', label: 'Дорогая итерация', hint: 'Во сколько раз дороже обычной, чтобы предупредить; 0 — не следить', unit: '×' },
  { key: 'durationAlertFactor', label: 'Долгая итерация', hint: 'Во сколько раз дольше обычной, чтобы предупредить; 0 — не следить', unit: '×' },
  { key: 'silenceAlertMin', label: 'Агент молчит', hint: 'Без событий столько минут — запись в журнал и уведомление; 0 — не следить', unit: 'мин' },
  { key: 'maxTaskRollbacks', label: 'Откатов задачи до блокировки', hint: 'Задача уходит в blocked.md, цикл берёт следующую; 0 — решает агент', unit: 'шт' },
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

const BASIC_LIMITS: NumericLoopSetting[] = ['maxIterationsPerRun', 'maxCostPerRunUsd', 'maxSessionCostUsd'];

function NumberFields({ config, patch, fields }: { config: ProjectConfig; patch: Patch; fields: NumberFieldSpec[] }) {
  const id = useId();
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-x-6 gap-y-5">
      {fields.map((field) => (
        <Field key={field.key} label={field.label} hint={field.hint} htmlFor={`${id}-${field.key}`}>
          <div className="flex items-center gap-2">
            <Input
              id={`${id}-${field.key}`}
              type="number"
              min={0}
              step={field.key === 'maxCostPerRunUsd' || field.key === 'maxSessionCostUsd' || field.key === 'costAlertFactor' || field.key === 'durationAlertFactor' ? 0.5 : 1}
              className="font-mono tabular"
              value={config.loop[field.key]}
              onChange={(event) => patch((current) => ({ ...current, loop: { ...current.loop, [field.key]: Number(event.target.value) } }))}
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
  const set = <K extends keyof LoopSettings>(key: K, value: LoopSettings[K]): void => patch((current) => ({ ...current, loop: { ...current.loop, [key]: value } }));
  return (
    <div className="flex flex-col gap-6">
      <NumberFields config={config} patch={patch} fields={NUMBER_FIELDS.filter((field) => BASIC_LIMITS.includes(field.key))} />
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-schedule`}
          checked={config.loop.schedule.enabled}
          onChange={(value) => set('schedule', { ...config.loop.schedule, enabled: value })}
          label="Работать по расписанию"
          description="Вне окна цикл ждёт его начала. Окно может переходить через полночь"
        />
        {config.loop.schedule.enabled ? (
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              с
              <Input type="time" className="w-28 font-mono" value={config.loop.schedule.from} onChange={(event) => set('schedule', { ...config.loop.schedule, from: event.target.value })} />
            </label>
            <label className="flex items-center gap-2 text-[13px] text-text-2">
              до
              <Input type="time" className="w-28 font-mono" value={config.loop.schedule.to} onChange={(event) => set('schedule', { ...config.loop.schedule, to: event.target.value })} />
            </label>
            <div className="flex gap-1" role="group" aria-label="Дни недели">
              {WEEK_DAYS.map(({ day, label }) => {
                const on = config.loop.schedule.days.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      set('schedule', {
                        ...config.loop.schedule,
                        days: on ? config.loop.schedule.days.filter((item) => item !== day) : [...config.loop.schedule.days, day],
                      })
                    }
                    className="size-8 rounded-md border border-line text-[12.5px] text-text-2 transition-colors aria-pressed:border-ink aria-pressed:bg-ink-soft aria-pressed:text-ink"
                  >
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
          onChange={(value) => set('pauseOnBattery', value)}
          label="Ждать зарядки"
          description="От батареи новая итерация не начинается; текущая доработает"
        />
      </div>
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-limit`}
          checked={config.loop.stopOnLimit}
          onChange={(value) => set('stopOnLimit', value)}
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

const DOCS_FILE_SUGGESTIONS = ['CLAUDE.md', 'AGENTS.md', 'docs/ARCHITECTURE.md'];

// Документ проекта: какой файл агент поддерживает в актуальном состоянии и как часто сверяет его с кодом
export function DocsEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const set = (docs: Partial<ProjectConfig['docs']>): void => patch((current) => ({ ...current, docs: { ...current.docs, ...docs } }));
  const every = config.docs.everyIterations;
  return (
    <div className="flex flex-col gap-5">
      <Field label="Файл" hint="В корне каждого репозитория. CLAUDE.md читает Claude Code, AGENTS.md — Codex и большинство других агентов" htmlFor={`${id}-file`}>
        <div className="flex flex-wrap items-center gap-2">
          <Input id={`${id}-file`} className="max-w-[240px] font-mono" value={config.docs.file} onChange={(event) => set({ file: event.target.value.trim() })} />
          {DOCS_FILE_SUGGESTIONS.filter((option) => option !== config.docs.file).map((option) => (
            <button key={option} type="button" onClick={() => set({ file: option })} className="rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 hover:border-line-strong hover:text-text">
              {option}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Сверять с кодом" htmlFor={`${id}-every`} hint={every > 0 ? `Каждая ${every}-я итерация с задачей: агент правит устаревшее и дописывает новое отдельным коммитом docs` : 'Не напоминать: агент правит документ только сам по себе'}>
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-text-2">раз в</span>
          <Input id={`${id}-every`} type="number" min={0} max={100} className="w-[90px] font-mono" value={every} onChange={(event) => set({ everyIterations: Math.max(0, Math.min(100, Math.round(Number(event.target.value) || 0))) })} />
          <span className="text-[13px] text-text-2">итераций · 0 — выключено</span>
        </div>
      </Field>
    </div>
  );
}

const BRANCH_PREFIX_PATTERN = /^[\w./-]+$/;
const BRANCH_PREFIX_SUGGESTIONS = ['night', 'autopilot', 'agent', 'auto/loop'];

// Ветка запуска: префикс, пример полного имени и выбор между новой веткой и текущими
export function BranchEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const set = <K extends keyof LoopSettings>(key: K, value: LoopSettings[K]): void => patch((current) => ({ ...current, loop: { ...current.loop, [key]: value } }));
  const prefix = config.loop.branchPrefix;
  const valid = BRANCH_PREFIX_PATTERN.test(prefix) && !prefix.endsWith('/') && !prefix.startsWith('/');
  const now = new Date();
  const pad = (value: number): string => String(value).padStart(2, '0');
  const example = `${prefix || '…'}/${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return (
    <div className="flex flex-col gap-4">
      <Switch id={`${id}-newbranch`} checked={config.loop.newBranchPerRun} onChange={(value) => set('newBranchPerRun', value)} label="Новая ветка на каждый запуск" description="Иначе цикл коммитит в текущие ветки репозиториев" />
      {config.loop.newBranchPerRun ? (
        <Field label="Префикс ветки" hint="Латиница, цифры, точки, дефисы и / внутри: например night или team/autopilot" htmlFor={`${id}-branch`}>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id={`${id}-branch`}
              className="max-w-[240px] font-mono"
              value={prefix}
              aria-invalid={!valid}
              onChange={(event) => set('branchPrefix', event.target.value.trim())}
            />
            {BRANCH_PREFIX_SUGGESTIONS.filter((option) => option !== prefix).map((option) => (
              <button key={option} type="button" onClick={() => set('branchPrefix', option)} className="rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 hover:border-line-strong hover:text-text">
                {option}
              </button>
            ))}
          </div>
          <p className={`mt-2 text-[12.5px] ${valid ? 'text-text-3' : 'text-fail'}`}>
            {valid ? (
              <>
                Ветка запуска сейчас: <span className="font-mono text-text-2">{example}</span>, откаты — <span className="font-mono text-text-2">{example}-failed-N</span>
              </>
            ) : (
              'Такой префикс git не примет: оставь латиницу, цифры, . _ - и / между словами'
            )}
          </p>
        </Field>
      ) : null}
    </div>
  );
}

// Тонкая настройка цикла: таймауты, паузы, починки, отправка ветки
export function LoopTuningEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const set = <K extends keyof LoopSettings>(key: K, value: LoopSettings[K]): void => patch((current) => ({ ...current, loop: { ...current.loop, [key]: value } }));
  return (
    <div className="flex flex-col gap-6">
      <NumberFields config={config} patch={patch} fields={NUMBER_FIELDS.filter((field) => !BASIC_LIMITS.includes(field.key))} />
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-push`}
          checked={config.loop.pushBranch}
          onChange={(value) => set('pushBranch', value)}
          label="Отправлять ветку после запуска"
          description="git push -u origin в репозиториях с origin, когда цикл остановится. Действие наружу: включай осознанно"
        />
        <Switch id={`${id}-sleep`} checked={config.loop.preventSleep} onChange={(value) => set('preventSleep', value)} label="Не давать компьютеру засыпать" description="Пока цикл работает" />
      </div>
      <BannedCommandsEditor patterns={config.loop.bannedCommands} onChange={(value) => set('bannedCommands', value)} />
    </div>
  );
}

// Запрещённые команды: по шаблону на строку. Строки правятся черновиком, в конфигурацию уходят только верные шаблоны
function BannedCommandsEditor({ patterns, onChange }: { patterns: string[]; onChange: (patterns: string[]) => void }) {
  const id = useId();
  const [draft, setDraft] = useState(patterns.join('\n'));
  const lines = draft.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
  const invalid = lines.filter((line) => !isValidPattern(line));
  return (
    <Field
      label="Запрещённые команды"
      htmlFor={`${id}-banned`}
      hint="Регулярное выражение на строку, сравнивается с командой агента. Попавшую команду цикл останавливает и объясняет агенту запрет"
      error={invalid.length > 0 ? `Неверные шаблоны: ${invalid.join(', ')}` : null}
    >
      <Textarea
        id={`${id}-banned`}
        rows={4}
        className="font-mono text-[12.5px]"
        placeholder={'git push\nload:bots .* [2-9][0-9]{2}'}
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = event.target.value.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);
          if (next.every(isValidPattern)) onChange(next);
        }}
      />
    </Field>
  );
}


export function AgentEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const env = Object.entries(config.agent.env);
  const setEnv = (entries: [string, string][]): void => patch((current) => ({ ...current, agent: { ...current.agent, env: Object.fromEntries(entries) } }));
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="mb-2 text-[13px] font-medium">Переменные окружения сессии</p>
        <div className="flex flex-col gap-2">
          {env.map(([key, value], index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
              <Input aria-label="Переменная" className="font-mono text-[12.5px]" value={key} onChange={(event) => setEnv(env.map((entry, i) => (i === index ? [event.target.value, entry[1]] : entry)))} />
              <Input aria-label="Значение" className="font-mono text-[12.5px]" value={value} onChange={(event) => setEnv(env.map((entry, i) => (i === index ? [entry[0], event.target.value] : entry)))} />
              <IconButton icon={Trash2} label="Убрать переменную" className="hover:text-fail" onClick={() => setEnv(env.filter((_, i) => i !== index))} />
            </div>
          ))}
        </div>
        <Button size="sm" variant="ghost" icon={Plus} className="mt-2" onClick={() => setEnv([...env, ['CLAUDE_CODE_', '']])}>
          Добавить переменную
        </Button>
      </div>
      <Field label="Дополнительные аргументы CLI" hint="По одному на строку, передаются claude как есть" htmlFor={`${id}-args`}>
        <Textarea
          id={`${id}-args`}
          rows={3}
          className="font-mono text-[12.5px]"
          value={config.agent.extraArgs.join('\n')}
          onChange={(event) => patch((current) => ({ ...current, agent: { ...current.agent, extraArgs: event.target.value.split('\n').filter((line) => line.trim()) } }))}
        />
      </Field>
    </div>
  );
}

// Какие задачи агент заводит сам: выключенный вид он не добавит в бэклог ни при планировании, ни при разбиении
export function FocusEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const toggle = (kind: TaskFocusKind, on: boolean): void =>
    patch((current) => {
      const next = on ? [...current.focus, kind] : current.focus.filter((entry) => entry !== kind);
      // Хотя бы один вид должен остаться: иначе агенту нечего планировать
      return next.length === 0 ? current : { ...current, focus: TASK_FOCUS_KINDS.filter((entry) => next.includes(entry)) };
    });
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
      {TASK_FOCUS_KINDS.map((kind) => (
        <Switch
          key={kind}
          id={`${id}-${kind}`}
          checked={config.focus.includes(kind)}
          onChange={(value) => toggle(kind, value)}
          label={TASK_FOCUS_LABELS[kind].label}
          description={TASK_FOCUS_LABELS[kind].prompt}
        />
      ))}
    </div>
  );
}

// Проверка новых задач после итерации: что сверять и что делать с отклонёнными
export function BacklogReviewEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const review = config.loop.backlogReview;
  const set = (change: Partial<BacklogReviewSettings>): void =>
    patch((current) => ({ ...current, loop: { ...current.loop, backlogReview: { ...current.loop.backlogReview, ...change } } }));
  const focusRestricted = config.focus.length < TASK_FOCUS_KINDS.length;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
        <Switch
          id={`${id}-enabled`}
          checked={review.enabled}
          onChange={(value) => set({ enabled: value })}
          label="Проверять новые задачи"
          description={`После итерации, которая дописала задачи, их сверяет модель профиля «Отчёт» (${config.models.summary.model}). Стоит центы`}
        />
        {review.enabled ? (
          <>
            <Switch
              id={`${id}-focus`}
              checked={review.checkFocus}
              onChange={(value) => set({ checkFocus: value })}
              label="Сверять с фокусом задач"
              description={focusRestricted ? 'Задачи выключенных видов отклоняются' : 'Сейчас в фокусе все виды: сверять не с чем'}
            />
            <Switch
              id={`${id}-blocked`}
              checked={review.checkBlocked}
              onChange={(value) => set({ checkBlocked: value })}
              label="Сверять с blocked.md"
              description="Задачи о том, что уже отклонено или отложено, отклоняются"
            />
          </>
        ) : null}
      </div>
      {review.enabled ? (
        <>
          <Field label="Отклонённые задачи" htmlFor={`${id}-action`}>
            <Select id={`${id}-action`} className="max-w-[420px]" value={review.action} onChange={(event) => set({ action: event.target.value === 'flag' ? 'flag' : 'block' })}>
              <option value="block">Убирать в blocked.md с причиной</option>
              <option value="flag">Оставлять, только предупреждать</option>
            </Select>
          </Field>
          <Field label="Свои правила" hint="Чего агенту нельзя заводить, своими словами. Например: не заводить задачи на документацию" htmlFor={`${id}-rules`}>
            <Textarea id={`${id}-rules`} rows={3} value={review.rules} onChange={(event) => set({ rules: event.target.value })} />
          </Field>
        </>
      ) : null}
    </div>
  );
}
