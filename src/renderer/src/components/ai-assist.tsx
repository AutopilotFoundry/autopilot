import * as Dialog from '@radix-ui/react-dialog';
import { Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';

import type {
  AssistChoice,
  AssistEnvironment,
  AssistEnvironmentAnswer,
  AssistField,
  AssistTarget,
} from '@shared/assist';
import { agentChain, agentKey, EFFORTS } from '@shared/project-config';
import type { AgentSetup, Effort, ProjectConfig } from '@shared/project-config';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';

import { agentTitle, effortText } from './config-editors';
import { Button, Field, Input, Select, Textarea } from './ui';

// Что увидит человек до траты токенов: одна сессия агента только для чтения, без правок проекта
export function AssistCostNote() {
  return (
    <p className="rounded-lg border border-line bg-sunken px-3.5 py-2.5 text-[12.5px] leading-relaxed text-text-2">
      {t('ui:assist.cost')}
    </p>
  );
}

// Модель подсказки по умолчанию: быстрая и дешёвая модель профиля «Отчёт» (у Claude — haiku) со средним усилием.
// Пробежать по проекту и написать черновик ей по силам; сильнее можно выбрать в окне
function assistModel(setup: AgentSetup): Omit<AssistChoice, 'agent'> {
  return { model: setup.models.summary.model, effort: 'medium' };
}

export function defaultAssistChoice(config: ProjectConfig): AssistChoice {
  const primary = agentChain(config)[0];
  return primary
    ? { agent: agentKey(primary), ...assistModel(primary) }
    : { agent: 'claude', model: 'haiku', effort: 'medium' };
}

export function AssistChoiceFields({
  config,
  choice,
  onChange,
}: {
  config: ProjectConfig;
  choice: AssistChoice;
  onChange: (choice: AssistChoice) => void;
}) {
  const id = useId();
  const chain = agentChain(config);
  return (
    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.9fr)] gap-3">
      <Field label={t('ui:assist.agent')} htmlFor={`${id}-agent`}>
        <Select
          id={`${id}-agent`}
          value={choice.agent}
          onChange={event => {
            const setup = chain.find(item => agentKey(item) === event.target.value);
            if (setup) onChange({ agent: agentKey(setup), ...assistModel(setup) });
          }}>
          {chain.map((setup, index) => (
            <option key={agentKey(setup)} value={agentKey(setup)}>
              {agentTitle(setup)}
              {index === 0 ? t('ui:assist.main') : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('ui:assist.model')} hint={t('ui:assist.modelHint')} htmlFor={`${id}-model`}>
        <Input
          id={`${id}-model`}
          className="font-mono text-[13px]"
          value={choice.model}
          onChange={event => onChange({ ...choice, model: event.target.value })}
        />
      </Field>
      <Field label={t('ui:assist.effort')} htmlFor={`${id}-effort`}>
        <Select
          id={`${id}-effort`}
          value={choice.effort}
          onChange={event => {
            const effort = EFFORTS.find(item => item === event.target.value);
            if (effort) onChange({ ...choice, effort });
          }}>
          {EFFORTS.map((effort: Effort) => (
            <option key={effort} value={effort}>
              {effortText(effort)}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}

export function AssistDialogFrame({
  open,
  onOpenChange,
  title,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-[fade_150ms_ease-out]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-48px)] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line bg-raised shadow-pop focus:outline-none">
          <Dialog.Title className="flex items-center gap-2 px-6 pt-5 text-[16px] font-semibold">
            <Sparkles className="size-4 text-ink" aria-hidden />
            {title}
          </Dialog.Title>
          <Dialog.Description className="sr-only">{t('ui:assist.dialogAbout')}</Dialog.Description>
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 py-4">{children}</div>
          <div className="flex justify-end gap-2 border-t border-line px-6 py-4">{footer}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Stage =
  | { kind: 'ask' }
  | { kind: 'running'; requestId: string }
  | { kind: 'result'; text: string; agent: string; costUsd: number | null }
  | { kind: 'error'; message: string };

// Кнопка «Сгенерировать с ИИ» у поля: окно с выбором агента и модели, ход работы и черновик, который можно
// поправить и вставить. Без подтверждения ничего не тратится и не меняется
export function AiFieldButton({
  field,
  target,
  config,
  value,
  onApply,
}: {
  field: AssistField;
  target: AssistTarget;
  config: ProjectConfig;
  value: string;
  onApply: (text: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: 'ask' });
  const [choice, setChoice] = useState<AssistChoice>(() => defaultAssistChoice(config));
  const [wish, setWish] = useState('');
  const run = (): void => {
    const requestId = crypto.randomUUID();
    setStage({ kind: 'running', requestId });
    call('assist.field', { requestId, target, field, current: value, wish, choice })
      .then(answer => setStage({ kind: 'result', ...answer }))
      .catch((error: unknown) => setStage({ kind: 'error', message: errorText(error) }));
  };
  const close = (next: boolean): void => {
    if (!next && stage.kind === 'running')
      void call('assist.cancel', { requestId: stage.requestId });
    if (!next) setStage({ kind: 'ask' });
    setOpen(next);
  };
  const label = t(`ui:assist.fields.${field}`);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-ink-soft">
        <Sparkles className="size-3.5" aria-hidden />
        {value.trim() ? t('ui:assist.improve') : t('ui:assist.generate')}
      </button>
      <AssistDialogFrame
        open={open}
        onOpenChange={close}
        title={t(value.trim() ? 'ui:assist.titleImprove' : 'ui:assist.titleWrite', { label })}
        footer={
          stage.kind === 'running' ? (
            <Button onClick={() => close(false)}>{t('ui:assist.stop')}</Button>
          ) : stage.kind === 'result' ? (
            <>
              <Button variant="ghost" onClick={run}>
                {t('ui:assist.again')}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onApply(stage.text);
                  close(false);
                }}>
                {t('ui:assist.insert')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                {t('ui:assist.cancel')}
              </Button>
              <Button
                variant="primary"
                icon={Sparkles}
                disabled={!choice.model.trim()}
                onClick={run}>
                {stage.kind === 'error' ? t('ui:assist.retry') : t('ui:assist.go')}
              </Button>
            </>
          )
        }>
        {stage.kind === 'result' ? (
          <>
            <Textarea
              rows={12}
              value={stage.text}
              onChange={event => setStage({ ...stage, text: event.target.value })}
            />
            <p className="text-[12px] text-text-3">
              {stage.agent}
              {stage.costUsd !== null ? ` · $${stage.costUsd.toFixed(2)}` : ''}
              {t('ui:assist.resultNote')}
            </p>
          </>
        ) : stage.kind === 'running' ? (
          <p className="animate-pulse text-[13.5px] text-text-2">
            {t('ui:assist.writing', { label })}
          </p>
        ) : (
          <>
            <AssistCostNote />
            <AssistChoiceFields config={config} choice={choice} onChange={setChoice} />
            <Field
              label={t('ui:assist.wish')}
              hint={value.trim() ? t('ui:assist.wishCurrent') : t('ui:assist.wishExample')}>
              <Input value={wish} onChange={event => setWish(event.target.value)} />
            </Field>
            {stage.kind === 'error' ? (
              <p className="text-[13px] text-fail">{stage.message}</p>
            ) : null}
          </>
        )}
      </AssistDialogFrame>
    </>
  );
}

type EnvironmentStage =
  | { kind: 'ask' }
  | { kind: 'running'; requestId: string }
  | { kind: 'result'; answer: AssistEnvironmentAnswer }
  | { kind: 'error'; message: string };

// «Подобрать с ИИ» у окружения слота: агент читает проект (compose, .env, скрипты) и предлагает порты, команды
// подъёма и остановки и папки из проекта. Предложение видно целиком и применяется только кнопкой
export function AiEnvironmentButton({
  target,
  config,
  onApply,
}: {
  target: AssistTarget;
  config: ProjectConfig;
  onApply: (environment: AssistEnvironment) => void;
}) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<EnvironmentStage>({ kind: 'ask' });
  const [choice, setChoice] = useState<AssistChoice>(() => defaultAssistChoice(config));
  const [wish, setWish] = useState('');
  const run = (): void => {
    const requestId = crypto.randomUUID();
    setStage({ kind: 'running', requestId });
    call('assist.environment', { requestId, target, wish, choice })
      .then(answer => setStage({ kind: 'result', answer }))
      .catch((error: unknown) => setStage({ kind: 'error', message: errorText(error) }));
  };
  const close = (next: boolean): void => {
    if (!next && stage.kind === 'running')
      void call('assist.cancel', { requestId: stage.requestId });
    if (!next) setStage({ kind: 'ask' });
    setOpen(next);
  };
  return (
    <>
      <Button size="sm" icon={Sparkles} onClick={() => setOpen(true)}>
        {t('ui:assist.environment.button')}
      </Button>
      <AssistDialogFrame
        open={open}
        onOpenChange={close}
        title={t('ui:assist.environment.title')}
        footer={
          stage.kind === 'running' ? (
            <Button onClick={() => close(false)}>{t('ui:assist.stop')}</Button>
          ) : stage.kind === 'result' ? (
            <>
              <Button variant="ghost" onClick={run}>
                {t('ui:assist.again')}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onApply(stage.answer.environment);
                  close(false);
                }}>
                {t('ui:assist.environment.apply')}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                {t('ui:assist.cancel')}
              </Button>
              <Button
                variant="primary"
                icon={Sparkles}
                disabled={!choice.model.trim()}
                onClick={run}>
                {stage.kind === 'error' ? t('ui:assist.retry') : t('ui:assist.go')}
              </Button>
            </>
          )
        }>
        {stage.kind === 'result' ? (
          <EnvironmentProposal answer={stage.answer} step={config.parallel.portStep} />
        ) : stage.kind === 'running' ? (
          <p className="animate-pulse text-[13.5px] text-text-2">
            {t('ui:assist.environment.running')}
          </p>
        ) : (
          <>
            <p className="text-[13px] leading-relaxed text-text-2">
              {t('ui:assist.environment.about')}
            </p>
            <AssistCostNote />
            <AssistChoiceFields config={config} choice={choice} onChange={setChoice} />
            <Field label={t('ui:assist.wish')} hint={t('ui:assist.environment.wishExample')}>
              <Input value={wish} onChange={event => setWish(event.target.value)} />
            </Field>
            {stage.kind === 'error' ? (
              <p className="text-[13px] text-fail">{stage.message}</p>
            ) : null}
          </>
        )}
      </AssistDialogFrame>
    </>
  );
}

function EnvironmentProposal({ answer, step }: { answer: AssistEnvironmentAnswer; step: number }) {
  const { environment } = answer;
  const empty = environment.ports.length === 0 && !environment.start.trim();
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      {empty ? <p className="text-text-2">{t('ui:assist.environment.none')}</p> : null}
      {environment.ports.length > 0 ? (
        <section className="flex flex-col gap-1">
          <h3 className="font-medium">{t('editors:parallel.ports')}</h3>
          <ul className="flex flex-col gap-0.5 font-mono text-[12.5px] text-text-2">
            {environment.ports.map(port => (
              <li key={port.name}>
                {port.name} · ${port.env} ·{' '}
                {t('ui:assist.environment.portSlots', {
                  first: port.base + step,
                  second: port.base + step * 2,
                })}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {environment.start.trim() ? (
        <ProposalCommand label={t('editors:parallel.envStart')} command={environment.start} />
      ) : null}
      {environment.stop.trim() ? (
        <ProposalCommand label={t('editors:parallel.envStop')} command={environment.stop} />
      ) : null}
      {environment.copyDirs.length > 0 ? (
        <p className="text-text-2">
          {t('editors:parallel.copyDirs')}:{' '}
          <span className="font-mono">{environment.copyDirs.join(', ')}</span>
        </p>
      ) : null}
      {environment.notes.length > 0 ? (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-text-2">
          {environment.notes.map(note => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <p className="text-[12px] text-text-3">
        {answer.agent}
        {answer.costUsd !== null ? ` · $${answer.costUsd.toFixed(2)}` : ''}
        {t('ui:assist.environment.resultNote')}
      </p>
    </div>
  );
}

function ProposalCommand({ label, command }: { label: string; command: string }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="font-medium">{label}</h3>
      <pre className="overflow-x-auto rounded-lg border border-line bg-sunken px-3 py-2 font-mono text-[12px] whitespace-pre-wrap">
        {command}
      </pre>
    </section>
  );
}
