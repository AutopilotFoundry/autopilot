import { Sparkles } from 'lucide-react';
import { useState } from 'react';

import { ASSIST_MODES } from '@shared/assist';
import type { AssistChoice, AssistMode, AssistSetup } from '@shared/assist';
import type { ProjectConfig, ProtectedPath } from '@shared/project-config';
import { withWorkStyle, WORK_STYLES } from '@shared/work-style';
import type { WorkStyle } from '@shared/work-style';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';

import { AssistChoiceFields, AssistCostNote, defaultAssistChoice } from './ai-assist';
import { ChoiceCards, withPreset } from './settings-extras';
import { Button, Field, Textarea } from './ui';

// Режим и стиль работы, которые человек выбрал до запуска быстрой настройки
export interface SetupChoice {
  mode: AssistMode;
  style: WorkStyle;
}

// Настройка, которую предложил агент, поверх черновика мастера: режим и стиль человека, затем найденное агентом —
// идея, цели, фокус, репозитории, окружение слота, правила и защищённые пути. Агент, ветки и лимиты остаются по умолчанию;
// пустое предложение не стирает значение по умолчанию
export function applySetup(
  config: ProjectConfig,
  setup: AssistSetup,
  choice: SetupChoice,
): ProjectConfig {
  const base = withWorkStyle(withPreset(config, choice.mode), choice.style);
  const { environment } = setup;
  return {
    ...base,
    name: setup.name,
    idea: setup.idea,
    goals: setup.goals,
    focus: setup.focus,
    // Слоты остаются как были: параллельную работу включает человек, агент только готовит её настройки
    parallel: {
      ...base.parallel,
      setup: environment.setup || base.parallel.setup,
      ports: environment.ports.length > 0 ? environment.ports : base.parallel.ports,
      start: environment.start || base.parallel.start,
      stop: environment.stop || base.parallel.stop,
      copyDirs: [...new Set([...base.parallel.copyDirs, ...environment.copyDirs])],
    },
    repos: base.repos.map(repo => {
      const found = setup.repos.find(entry => entry.repo === repo.name);
      if (!found) return repo;
      return {
        ...repo,
        kind: found.kind ?? repo.kind,
        rebuildCommand: found.rebuild || repo.rebuildCommand,
        checks:
          found.checks.length > 0
            ? found.checks.map(check => ({
                kind: 'command' as const,
                name: check.name,
                command: check.command,
              }))
            : repo.checks,
      };
    }),
    workflow: {
      ...base.workflow,
      layers: setup.layers.length > 0 ? setup.layers : base.workflow.layers,
    },
    review: { ...base.review, rules: setup.reviewRules || base.review.rules },
    protectedPaths: mergeProtected(base.protectedPaths, setup.protectedPaths),
    loop: {
      ...base.loop,
      // Проверка новых задач включается с правилами, когда задачи заводит не только человек
      backlogReview: setup.backlogRules
        ? {
            ...base.loop.backlogReview,
            enabled: choice.style !== 'control',
            rules: setup.backlogRules,
          }
        : base.loop.backlogReview,
      git: { ...base.loop.git, commitRules: setup.commitRules || base.loop.git.commitRules },
    },
  };
}

// Свои пути человека остаются, предложенные добавляются без повторов шаблона
function mergeProtected(own: ProtectedPath[], proposed: ProtectedPath[]): ProtectedPath[] {
  const known = new Set(own.map(path => path.pattern));
  return [...own, ...proposed.filter(path => !known.has(path.pattern))];
}

// Быстрая настройка нового проекта: человек пишет пару фраз — тон, агент изучает папку и заполняет мастер
export function QuickSetupCard({
  rootDir,
  config,
  onDone,
}: {
  rootDir: string;
  config: ProjectConfig;
  onDone: (
    setup: AssistSetup,
    choice: SetupChoice,
    meta: { agent: string; costUsd: number | null },
  ) => void;
}) {
  const [wish, setWish] = useState('');
  const [setupChoice, setSetupChoice] = useState<SetupChoice>({
    mode: 'balanced',
    style: 'partner',
  });
  const [choice, setChoice] = useState<AssistChoice>(() => defaultAssistChoice(config));
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (): void => {
    const requestId = crypto.randomUUID();
    setRunning(requestId);
    setError(null);
    call('assist.setup', { requestId, target: { rootDir, config }, wish, choice, ...setupChoice })
      .then(answer =>
        onDone(answer.setup, setupChoice, { agent: answer.agent, costUsd: answer.costUsd }),
      )
      .catch((failure: unknown) => setError(errorText(failure)))
      .finally(() => setRunning(null));
  };
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-ink/40 bg-raised p-5">
      <div>
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          <Sparkles className="size-4 text-ink" aria-hidden />
          {t('ui:quickSetup.title')}
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-text-2">{t('ui:quickSetup.about')}</p>
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-medium">{t('ui:workStyle.question')}</p>
        <ChoiceCards
          label={t('ui:workStyle.label')}
          options={WORK_STYLES}
          value={setupChoice.style}
          onChange={style => setSetupChoice(current => ({ ...current, style }))}
          name={style => t(`ui:workStyle.${style}.name`)}
          about={style => t(`ui:workStyle.${style}.about`)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-[13px] font-medium">{t('ui:quickSetup.modeQuestion')}</p>
        <ChoiceCards
          label={t('ui:presets.label')}
          options={ASSIST_MODES}
          value={setupChoice.mode}
          onChange={mode => setSetupChoice(current => ({ ...current, mode }))}
          name={mode => t(`ui:presets.${mode}.name`)}
          about={mode => t(`ui:presets.${mode}.about`)}
        />
      </div>
      <Field label={t('ui:quickSetup.wish')} hint={t('ui:quickSetup.wishHint')}>
        <Textarea rows={3} value={wish} onChange={event => setWish(event.target.value)} />
      </Field>
      <AssistChoiceFields config={config} choice={choice} onChange={setChoice} />
      <AssistCostNote />
      {error ? <p className="text-[13px] text-fail">{error}</p> : null}
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          icon={Sparkles}
          busy={running !== null}
          disabled={!choice.model.trim()}
          onClick={run}>
          {running ? t('ui:quickSetup.running') : t('ui:quickSetup.run')}
        </Button>
        {running ? (
          <Button
            variant="ghost"
            onClick={() => void call('assist.cancel', { requestId: running })}>
            {t('ui:quickSetup.stop')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

// Что настроилось: короткая сводка от агента, чтобы человек понял, на чём поедет цикл, и поправил тон
export function SetupSummary({
  setup,
  choice,
  meta,
}: {
  setup: AssistSetup;
  choice: SetupChoice;
  meta: { agent: string; costUsd: number | null };
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ok/40 bg-raised p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold">{t('ui:quickSetup.result')}</h3>
        <span className="text-[12px] text-text-3">
          {meta.agent}
          {meta.costUsd !== null ? ` · $${meta.costUsd.toFixed(2)}` : ''}
        </span>
      </div>
      <p className="text-[13px] text-text-2">
        {t('ui:quickSetup.modeLabel')}{' '}
        <span className="font-medium text-text">{t(`ui:presets.${choice.mode}.name`)}</span>
        {' · '}
        {t('ui:quickSetup.styleLabel')}{' '}
        <span className="font-medium text-text">{t(`ui:workStyle.${choice.style}.name`)}</span>
        {setup.backlog.trim()
          ? t('ui:quickSetup.firstTasks', {
              count: setup.backlog.split('\n').filter(line => line.startsWith('- [ ]')).length,
            })
          : ''}
      </p>
      <ul className="flex flex-col gap-2">
        {setup.summary.map(item => (
          <li key={item.title} className="text-[13px] leading-relaxed">
            <span className="font-medium">{item.title}.</span>{' '}
            <span className="text-text-2">{item.detail}</span>
          </li>
        ))}
      </ul>
      <p className="text-[12.5px] text-text-3">{t('ui:quickSetup.adjust')}</p>
    </div>
  );
}
