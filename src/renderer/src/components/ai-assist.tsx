import * as Dialog from '@radix-ui/react-dialog';
import { Sparkles } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';

import { ASSIST_FIELD_LABELS } from '@shared/assist';
import type { AssistChoice, AssistField, AssistTarget } from '@shared/assist';
import { agentChain, agentKey, EFFORTS } from '@shared/project-config';
import type { AgentSetup, Effort, ProjectConfig } from '@shared/project-config';

import { call, errorText } from '../lib/api';

import { agentTitle, EFFORT_TEXT } from './config-editors';
import { Button, Field, Input, Select, Textarea } from './ui';

// Что увидит человек до траты токенов: одна сессия агента только для чтения, без правок проекта
export function AssistCostNote() {
  return (
    <p className="rounded-lg border border-line bg-sunken px-3.5 py-2.5 text-[12.5px] leading-relaxed text-text-2">
      Это одна сессия выбранного агента: он прочитает проект (README, документацию, структуру) и
      ничего в нём не изменит. Обычно 1–3 минуты. По подписке тратится часть лимита, по API — обычно
      от нескольких центов до доллара, в зависимости от модели. Результат ты увидишь и поправишь до
      того, как он попадёт в настройки.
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
      <Field label="Агент" htmlFor={`${id}-agent`}>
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
              {index === 0 ? ' — основной' : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Модель"
        hint="По умолчанию быстрая и дешёвая; для сложного проекта можно сильнее"
        htmlFor={`${id}-model`}>
        <Input
          id={`${id}-model`}
          className="font-mono text-[13px]"
          value={choice.model}
          onChange={event => onChange({ ...choice, model: event.target.value })}
        />
      </Field>
      <Field label="Усилие" htmlFor={`${id}-effort`}>
        <Select
          id={`${id}-effort`}
          value={choice.effort}
          onChange={event => {
            const effort = EFFORTS.find(item => item === event.target.value);
            if (effort) onChange({ ...choice, effort });
          }}>
          {EFFORTS.map((effort: Effort) => (
            <option key={effort} value={effort}>
              {EFFORT_TEXT[effort]}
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
          <Dialog.Description className="sr-only">
            Подсказка ИИ по проекту: агент только читает папку проекта
          </Dialog.Description>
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
  const label = ASSIST_FIELD_LABELS[field];
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-ink transition-colors hover:bg-ink-soft">
        <Sparkles className="size-3.5" aria-hidden />
        {value.trim() ? 'Улучшить с ИИ' : 'Сгенерировать с ИИ'}
      </button>
      <AssistDialogFrame
        open={open}
        onOpenChange={close}
        title={`${label}: ${value.trim() ? 'улучшить' : 'написать'} с ИИ`}
        footer={
          stage.kind === 'running' ? (
            <Button onClick={() => close(false)}>Остановить</Button>
          ) : stage.kind === 'result' ? (
            <>
              <Button variant="ghost" onClick={run}>
                Ещё вариант
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onApply(stage.text);
                  close(false);
                }}>
                Вставить в поле
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => close(false)}>
                Отмена
              </Button>
              <Button
                variant="primary"
                icon={Sparkles}
                disabled={!choice.model.trim()}
                onClick={run}>
                {stage.kind === 'error' ? 'Попробовать снова' : 'Сгенерировать'}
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
              {stage.costUsd !== null ? ` · $${stage.costUsd.toFixed(2)}` : ''}. Можно поправить
              прямо здесь; в поле попадёт после «Вставить», а в проект — после «Сохранить
              настройки».
            </p>
          </>
        ) : stage.kind === 'running' ? (
          <p className="animate-pulse text-[13.5px] text-text-2">
            Агент читает проект и пишет «{label}»…
          </p>
        ) : (
          <>
            <AssistCostNote />
            <AssistChoiceFields config={config} choice={choice} onChange={setChoice} />
            <Field
              label="Пожелание (необязательно)"
              hint={
                value.trim()
                  ? 'Текущий текст поля агент возьмёт за основу и сохранит твои решения'
                  : 'Например: «упор на безопасность», «коротко», «для команды из двух человек»'
              }>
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
