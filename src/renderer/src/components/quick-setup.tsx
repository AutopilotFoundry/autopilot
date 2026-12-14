import { Sparkles } from 'lucide-react';
import { useState } from 'react';

import type { AssistChoice, AssistSetup } from '@shared/assist';
import type { ProjectConfig } from '@shared/project-config';

import { call, errorText } from '../lib/api';

import { AssistChoiceFields, AssistCostNote, defaultAssistChoice } from './ai-assist';
import { withPreset } from './settings-extras';
import { Button, Field, Textarea } from './ui';

const MODE_TEXT: Record<AssistSetup['mode'], string> = {
  economy: 'Экономный',
  balanced: 'Сбалансированный',
  quality: 'Максимум качества',
};

// Настройка, которую предложил агент, поверх черновика мастера: название, идея, цели, режим, фокус и проверки
// найденных репозиториев. Остальное (агент, ветки, лимиты) остаётся по умолчанию
export function applySetup(config: ProjectConfig, setup: AssistSetup): ProjectConfig {
  const withMode = withPreset(config, setup.mode);
  return {
    ...withMode,
    name: setup.name,
    idea: setup.idea,
    goals: setup.goals,
    focus: setup.focus,
    repos: withMode.repos.map(repo => {
      const found = setup.checks.find(entry => entry.repo === repo.name);
      if (!found || found.checks.length === 0) return repo;
      return {
        ...repo,
        checks: found.checks.map(check => ({
          kind: 'command' as const,
          name: check.name,
          command: check.command,
        })),
      };
    }),
  };
}

// Быстрая настройка нового проекта: человек пишет пару фраз — тон, агент изучает папку и заполняет мастер
export function QuickSetupCard({
  rootDir,
  config,
  onDone,
}: {
  rootDir: string;
  config: ProjectConfig;
  onDone: (setup: AssistSetup, meta: { agent: string; costUsd: number | null }) => void;
}) {
  const [wish, setWish] = useState('');
  const [choice, setChoice] = useState<AssistChoice>(() => defaultAssistChoice(config));
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = (): void => {
    const requestId = crypto.randomUUID();
    setRunning(requestId);
    setError(null);
    call('assist.setup', { requestId, target: { rootDir, config }, wish, choice })
      .then(answer => onDone(answer.setup, { agent: answer.agent, costUsd: answer.costUsd }))
      .catch((failure: unknown) => setError(errorText(failure)))
      .finally(() => setRunning(null));
  };
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-ink/40 bg-raised p-5">
      <div>
        <h3 className="flex items-center gap-2 text-[15px] font-semibold">
          <Sparkles className="size-4 text-ink" aria-hidden />
          Быстрая настройка с ИИ
        </h3>
        <p className="mt-1 text-[13px] leading-relaxed text-text-2">
          Расскажи в паре фраз, что это за проект и чего ты от него хочешь. Агент изучит папку и сам
          заполнит идею, цели, режим работы, проверки и первые задачи. Ты увидишь, что настроилось и
          почему, и всё можно поправить. Можно пропустить и настроить вручную по шагам.
        </p>
      </div>
      <Field
        label="Что за проект и чего хочешь"
        hint="Например: «Телеграм-бот для записи к врачу. Нужен стабильный MVP за неделю, без лишних фич, бюджет небольшой»">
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
          {running ? 'Агент изучает проект…' : 'Настроить с ИИ'}
        </Button>
        {running ? (
          <Button
            variant="ghost"
            onClick={() => void call('assist.cancel', { requestId: running })}>
            Остановить
          </Button>
        ) : null}
      </div>
    </div>
  );
}

// Что настроилось: короткая сводка от агента, чтобы человек понял, на чём поедет цикл, и поправил тон
export function SetupSummary({
  setup,
  meta,
}: {
  setup: AssistSetup;
  meta: { agent: string; costUsd: number | null };
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ok/40 bg-raised p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold">Что настроилось</h3>
        <span className="text-[12px] text-text-3">
          {meta.agent}
          {meta.costUsd !== null ? ` · $${meta.costUsd.toFixed(2)}` : ''}
        </span>
      </div>
      <p className="text-[13px] text-text-2">
        Режим: <span className="font-medium text-text">{MODE_TEXT[setup.mode]}</span>
        {setup.backlog.trim()
          ? ` · первых задач: ${setup.backlog.split('\n').filter(line => line.startsWith('- [ ]')).length}`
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
      <p className="text-[12.5px] text-text-3">
        Всё это можно поменять на шагах ниже и потом в настройках проекта.
      </p>
    </div>
  );
}
