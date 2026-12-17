import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import type { AssistMode } from '@shared/assist';
import type { AgentProvider, ProjectConfig } from '@shared/project-config';
import { withWorkStyle, WORK_STYLES, workStyleOf } from '@shared/work-style';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { useProjects } from '../lib/queries';

import { Button, IconButton, Input, Select } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

interface Preset {
  id: AssistMode;
  models: Record<'claude' | 'codex', ProjectConfig['models']>;
  loop: Pick<
    ProjectConfig['loop'],
    'fixAttempts' | 'maxTaskRollbacks' | 'maxSessionCostUsd' | 'costAlertFactor'
  >;
}

const profile = (model: string, effort: ProjectConfig['models']['task']['effort']) => ({
  model,
  effort,
});

// Режимы работы: модели, починки и пороги экономии одним кликом. Остальные настройки не трогаются
export const PRESETS: Preset[] = [
  {
    id: 'economy',
    models: {
      claude: {
        task: profile('sonnet', 'medium'),
        simple: profile('haiku', 'low'),
        hard: profile('opus', 'medium'),
        plan: profile('haiku', 'medium'),
        fix: profile('haiku', 'medium'),
        summary: profile('haiku', 'low'),
      },
      codex: {
        task: profile('gpt-5-codex', 'low'),
        simple: profile('gpt-5-codex', 'low'),
        hard: profile('gpt-5-codex', 'high'),
        plan: profile('gpt-5-codex', 'low'),
        fix: profile('gpt-5-codex', 'low'),
        summary: profile('gpt-5-codex', 'low'),
      },
    },
    loop: { fixAttempts: 1, maxTaskRollbacks: 1, maxSessionCostUsd: 1, costAlertFactor: 2 },
  },
  {
    id: 'balanced',
    models: {
      claude: {
        task: profile('opus', 'low'),
        simple: profile('sonnet', 'medium'),
        hard: profile('opus', 'high'),
        plan: profile('sonnet', 'medium'),
        fix: profile('sonnet', 'medium'),
        summary: profile('haiku', 'low'),
      },
      codex: {
        task: profile('gpt-5-codex', 'medium'),
        simple: profile('gpt-5-codex', 'low'),
        hard: profile('gpt-5-codex', 'high'),
        plan: profile('gpt-5-codex', 'medium'),
        fix: profile('gpt-5-codex', 'low'),
        summary: profile('gpt-5-codex', 'low'),
      },
    },
    loop: { fixAttempts: 2, maxTaskRollbacks: 2, maxSessionCostUsd: 0, costAlertFactor: 3 },
  },
  {
    id: 'quality',
    models: {
      claude: {
        task: profile('opus', 'high'),
        simple: profile('sonnet', 'high'),
        hard: profile('opus', 'max'),
        plan: profile('opus', 'medium'),
        fix: profile('opus', 'medium'),
        summary: profile('sonnet', 'low'),
      },
      codex: {
        task: profile('gpt-5-codex', 'high'),
        simple: profile('gpt-5-codex', 'medium'),
        hard: profile('gpt-5-codex', 'high'),
        plan: profile('gpt-5-codex', 'high'),
        fix: profile('gpt-5-codex', 'medium'),
        summary: profile('gpt-5-codex', 'low'),
      },
    },
    loop: { fixAttempts: 3, maxTaskRollbacks: 3, maxSessionCostUsd: 0, costAlertFactor: 4 },
  },
];

const PRESET_LOOP_KEYS = [
  'fixAttempts',
  'maxTaskRollbacks',
  'maxSessionCostUsd',
  'costAlertFactor',
] as const;

// Модели режима для агента. У своего CLI и OpenCode имена моделей зависят от команды и провайдеров:
// режим меняет им только пороги, модели остаются свои
function presetModels(preset: Preset, provider: AgentProvider): ProjectConfig['models'] | null {
  return provider === 'claude' || provider === 'codex' ? preset.models[provider] : null;
}

function presetMatches(preset: Preset, config: ProjectConfig): boolean {
  const models = presetModels(preset, config.agent.provider);
  const loopMatches = PRESET_LOOP_KEYS.every(key => preset.loop[key] === config.loop[key]);
  if (models === null) return loopMatches;
  return loopMatches && JSON.stringify(models) === JSON.stringify(config.models);
}

// Режим работы поверх конфигурации: модели основного и запасных Claude и Codex, пороги починок и экономии
export function withPreset(config: ProjectConfig, id: Preset['id']): ProjectConfig {
  const preset = PRESETS.find(item => item.id === id);
  if (!preset) return config;
  return {
    ...config,
    models: presetModels(preset, config.agent.provider) ?? config.models,
    loop: { ...config.loop, ...preset.loop },
    // Запасные Claude и Codex получают модели того же режима: иначе при лимите основного режим теряется
    agent: {
      ...config.agent,
      fallbacks: config.agent.fallbacks.map(fallback => ({
        ...fallback,
        models: presetModels(preset, fallback.provider) ?? fallback.models,
      })),
    },
  };
}

// Режим, которому соответствуют модели и пороги; null — человек настроил по-своему
export function presetOf(config: ProjectConfig): AssistMode | null {
  return PRESETS.find(preset => presetMatches(preset, config))?.id ?? null;
}

export function PresetPicker({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const active = PRESETS.find(preset => presetMatches(preset, config));
  return (
    <div className="flex flex-col gap-2">
      <ChoiceCards
        label={t('ui:presets.label')}
        options={PRESETS.map(preset => preset.id)}
        value={active?.id ?? null}
        onChange={id => patch(current => withPreset(current, id))}
        name={id => t(`ui:presets.${id}.name`)}
        about={id => t(`ui:presets.${id}.about`)}
      />
      {!active ? <p className="text-[12.5px] text-text-3">{t('ui:presets.custom')}</p> : null}
    </div>
  );
}

// Стиль работы: сколько свободы у агента и где вмешивается человек; выставляет настройки процесса
export function WorkStylePicker({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const active = workStyleOf(config);
  return (
    <div className="flex flex-col gap-2">
      <ChoiceCards
        label={t('ui:workStyle.label')}
        options={WORK_STYLES}
        value={active}
        onChange={style => patch(current => withWorkStyle(current, style))}
        name={style => t(`ui:workStyle.${style}.name`)}
        about={style => t(`ui:workStyle.${style}.about`)}
      />
      {!active ? <p className="text-[12.5px] text-text-3">{t('ui:workStyle.custom')}</p> : null}
    </div>
  );
}

// Выбор одного варианта карточками с названием и пояснением
export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
  name,
  about,
}: {
  label: string;
  options: readonly T[];
  value: T | null;
  onChange: (value: T) => void;
  name: (value: T) => string;
  about: (value: T) => string;
}) {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2"
      role="radiogroup"
      aria-label={label}>
      {options.map(option => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className="flex flex-col gap-1 rounded-lg border border-line bg-raised px-4 py-3 text-left transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:bg-ink-soft">
          <span className="text-[13.5px] font-semibold">{name(option)}</span>
          <span className="text-[12px] leading-snug text-text-3">{about(option)}</span>
        </button>
      ))}
    </div>
  );
}

// Свои подстановки промпта: {{имя}} → значение. Удобно для ссылок, стека, правил команды
export function VariablesEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const entries = Object.entries(config.variables);
  const set = (next: [string, string][]): void =>
    patch(current => ({ ...current, variables: Object.fromEntries(next) }));
  return (
    <div className="flex flex-col gap-2">
      {entries.length === 0 ? (
        <p className="text-[13px] text-text-3">
          {t('ui:variables.empty')} {'{{stack}}'}
        </p>
      ) : null}
      {entries.map(([key, value], index) => (
        <div key={index} className="grid grid-cols-[200px_minmax(0,1fr)_auto] items-start gap-2">
          <Input
            aria-label={t('ui:variables.name')}
            className="font-mono text-[13px]"
            value={key}
            onChange={event =>
              set(
                entries.map((entry, i) =>
                  i === index ? [event.target.value.replace(/[^\w]/g, ''), entry[1]] : entry,
                ),
              )
            }
          />
          <Input
            aria-label={t('ui:variables.value')}
            value={value}
            onChange={event =>
              set(entries.map((entry, i) => (i === index ? [entry[0], event.target.value] : entry)))
            }
          />
          <IconButton
            icon={Trash2}
            label={t('ui:variables.remove', { name: key })}
            className="hover:text-fail"
            onClick={() => set(entries.filter((_, i) => i !== index))}
          />
        </div>
      ))}
      <Button
        size="sm"
        variant="ghost"
        icon={Plus}
        className="self-start"
        onClick={() => set([...entries, [`var${entries.length + 1}`, '']])}>
        {t('ui:variables.add')}
      </Button>
    </div>
  );
}

const COPY_PARTS = [
  { key: 'models' },
  { key: 'loop' },
  { key: 'tagRules' },
  { key: 'subagents' },
  { key: 'protectedPaths' },
  { key: 'agent' },
  { key: 'variables' },
] as const;

type CopyPart = (typeof COPY_PARTS)[number]['key'];

// Перенос настроек из другого проекта в черновик: изменения видно до сохранения, их можно отменить
export function CopyFromProject({ projectId, patch }: { projectId: string; patch: Patch }) {
  const id = useId();
  const client = useQueryClient();
  const projects = useProjects();
  const others = (projects.data ?? []).filter(
    project => project.id !== projectId && project.configError === null,
  );
  const [source, setSource] = useState('');
  const [parts, setParts] = useState<CopyPart[]>(['models', 'loop', 'tagRules']);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (others.length === 0) return <p className="text-[13px] text-text-3">{t('ui:copy.none')}</p>;
  const copy = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const details = await client.fetchQuery({
        queryKey: ['project', source],
        queryFn: () => call('projects.get', { projectId: source }),
      });
      const from = details.config;
      if (!from) throw new Error(t('ui:copy.unreadable'));
      patch(current => ({
        ...current,
        ...(parts.includes('models') ? { models: from.models } : {}),
        ...(parts.includes('loop') ? { loop: from.loop } : {}),
        ...(parts.includes('tagRules') ? { tagRules: from.tagRules } : {}),
        ...(parts.includes('subagents') ? { subagents: from.subagents } : {}),
        ...(parts.includes('protectedPaths') ? { protectedPaths: from.protectedPaths } : {}),
        ...(parts.includes('agent') ? { agent: from.agent } : {}),
        ...(parts.includes('variables') ? { variables: from.variables } : {}),
      }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Select
          id={`${id}-source`}
          aria-label={t('ui:copy.source')}
          className="max-w-[280px]"
          value={source}
          onChange={event => setSource(event.target.value)}>
          <option value="">{t('ui:copy.choose')}</option>
          {others.map(project => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </Select>
        {COPY_PARTS.map(part => (
          <label key={part.key} className="flex items-center gap-1.5 text-[13px] text-text-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--ink)]"
              checked={parts.includes(part.key)}
              onChange={event =>
                setParts(list =>
                  event.target.checked
                    ? [...list, part.key]
                    : list.filter(item => item !== part.key),
                )
              }
            />
            {t(`ui:copy.${part.key}`)}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={!source || parts.length === 0} busy={busy} onClick={() => void copy()}>
          {t('ui:copy.run')}
        </Button>
        <span className="text-[12.5px] text-text-3">{t('ui:copy.note')}</span>
      </div>
      {error ? <p className="text-[12.5px] text-fail">{error}</p> : null}
    </div>
  );
}
