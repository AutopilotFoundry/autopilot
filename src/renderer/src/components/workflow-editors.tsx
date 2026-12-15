import { Globe, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import {
  CONTENT_SCOPE_LABELS,
  CONTENT_SCOPES,
  DEFAULT_ACCEPTANCE_ASPECTS,
  DEFAULT_DELIVERY_LAYERS,
} from '@shared/project-config';
import type {
  BrowserMode,
  ContentScope,
  DeliveryMode,
  NewTaskSource,
  ProjectConfig,
  WorkflowSettings,
} from '@shared/project-config';

import { call, errorText } from '../lib/api';

import { QueueModelsEditor } from './config-editors';
import { Button, Field, IconButton, Input, Switch, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

const MAX_ITEMS = 12;

// Выбор одного варианта карточками: название и что он значит на деле
function ChoiceCards<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; title: string; about: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      className={`grid gap-2 ${options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}
      role="radiogroup"
      aria-label={label}>
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className="flex flex-col gap-1 rounded-lg border border-line bg-raised px-4 py-3 text-left transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:bg-ink-soft">
          <span className="text-[13.5px] font-semibold">{option.title}</span>
          <span className="text-[12px] leading-snug text-text-3">{option.about}</span>
        </button>
      ))}
    </div>
  );
}

const DELIVERY_OPTIONS: { value: DeliveryMode; title: string; about: string }[] = [
  {
    value: 'iterative',
    title: 'Задача за задачей',
    about: 'Агент делает задачу как она написана и берёт следующую по порядку бэклога',
  },
  {
    value: 'complete',
    title: 'Доводить до конца',
    about:
      'Возможность считается готовой, только когда сделаны все слои ниже. Недоделанное встаёт следующими задачами, к другим фичам агент не перескакивает',
  },
];

const NEW_TASK_OPTIONS: { value: NewTaskSource; title: string; about: string }[] = [
  {
    value: 'agent',
    title: 'Агент заводит сам',
    about:
      'Дописывает задачи по ходу работы, а на пустом бэклоге планирует новые по идее и целям проекта',
  },
  {
    value: 'human',
    title: 'Только мои задачи',
    about:
      'Агент лишь делит текущую задачу на части. Бэклог опустел — цикл останавливается и не придумывает работу',
  },
];

const CONTENT_ABOUT: Record<ContentScope, string> = {
  none: 'Только механика и пустые состояния',
  sample: 'Немного примеров, чтобы потрогать руками',
  full: 'Всё нужное для пользователей, в разумных пределах',
};

// Редактируемый список строк: слои «готово», аспекты приёмки. Пустым он не бывает
function TextList({
  label,
  items,
  defaults,
  placeholder,
  onChange,
}: {
  label: string;
  items: string[];
  defaults: string[];
  placeholder: string;
  onChange: (items: string[]) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const add = (): void => {
    const clean = draft.trim();
    if (!clean || items.includes(clean) || items.length >= MAX_ITEMS) return;
    onChange([...items, clean]);
    setDraft('');
  };
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1.5" aria-label={label}>
        {items.map((item, index) => (
          <li
            key={item}
            className="flex items-center gap-2 rounded-md border border-line bg-raised py-1 pr-1 pl-3 text-[13px]">
            <span className="w-4 shrink-0 text-text-3">{index + 1}</span>
            <span className="min-w-0 flex-1">{item}</span>
            <IconButton
              icon={Trash2}
              label={`Убрать «${item}»`}
              disabled={items.length <= 1}
              onClick={() => onChange(items.filter(entry => entry !== item))}
            />
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <Input
          id={id}
          value={draft}
          aria-label={`${label}: добавить`}
          placeholder={placeholder}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button icon={Plus} disabled={!draft.trim() || items.length >= MAX_ITEMS} onClick={add}>
          Добавить
        </Button>
      </div>
      {items.join('\n') !== defaults.join('\n') ? (
        <button
          type="button"
          className="self-start text-[12.5px] text-ink hover:underline"
          onClick={() => onChange(defaults)}>
          Вернуть по умолчанию
        </button>
      ) : null}
    </div>
  );
}

const MAX_RETURNS = 10;

// Роль приёмки: включена ли, сколько раз может вернуть задачу, и свои настройки ниже
function RoleBlock({
  id,
  label,
  description,
  enabled,
  maxReturns,
  onEnabled,
  onMaxReturns,
  children,
}: {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  maxReturns: number;
  onEnabled: (enabled: boolean) => void;
  onMaxReturns: (maxReturns: number) => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-t border-line pt-4">
      <Switch
        id={id}
        checked={enabled}
        onChange={onEnabled}
        label={label}
        description={description}
      />
      {enabled ? (
        <>
          <Field
            label="Возвратов на доработку"
            hint="Сколько раз может вернуть одну задачу подзадачами. 0 — сразу отдаёт человеку то, что не принял"
            htmlFor={`${id}-returns`}>
            <Input
              id={`${id}-returns`}
              type="number"
              min={0}
              max={MAX_RETURNS}
              className="w-[120px] font-mono"
              value={maxReturns}
              onChange={event =>
                onMaxReturns(
                  Math.max(0, Math.min(MAX_RETURNS, Math.round(Number(event.target.value) || 0))),
                )
              }
            />
          </Field>
          {children}
        </>
      ) : null}
    </div>
  );
}

// Как цикл ведёт работу: доводка возможностей до конца, из чего состоит «готово», приёмка, кто ставит задачи
export function WorkflowEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const workflow = config.workflow;
  const acceptance = workflow.acceptance;
  const set = (change: Partial<WorkflowSettings>): void =>
    patch(current => ({ ...current, workflow: { ...current.workflow, ...change } }));
  const setAcceptance = (change: Partial<WorkflowSettings['acceptance']>): void =>
    set({ acceptance: { ...acceptance, ...change } });
  return (
    <div className="flex flex-col gap-6">
      <Field label="Как делать задачи">
        <ChoiceCards
          label="Как делать задачи"
          value={workflow.delivery}
          options={DELIVERY_OPTIONS}
          onChange={delivery => set({ delivery })}
        />
      </Field>
      {workflow.delivery === 'complete' ? (
        <>
          <Field
            label="Что значит «готово»"
            hint="Слои, которые агент доводит у каждой возможности. Неприменимые к задаче он пропускает: у библиотеки нет окна">
            <TextList
              label="Слои"
              items={workflow.layers}
              defaults={DEFAULT_DELIVERY_LAYERS}
              placeholder="Например: звуки и анимации, локализация, запись в журнал"
              onChange={layers => set({ layers })}
            />
          </Field>
          <Field
            label="Наполнение"
            hint="Сколько контента и данных агент добавляет к возможности. «Не нужно» — только механика">
            <ChoiceCards
              label="Наполнение"
              value={workflow.content}
              options={CONTENT_SCOPES.map(scope => ({
                value: scope,
                title: CONTENT_SCOPE_LABELS[scope].label,
                about: CONTENT_ABOUT[scope],
              }))}
              onChange={content => set({ content })}
            />
          </Field>
          <div className="flex flex-col gap-5 rounded-lg border border-line bg-raised p-4">
            <Switch
              id={`${id}-acceptance`}
              checked={acceptance.enabled}
              onChange={enabled => setAcceptance({ enabled })}
              label="Приёмка возможностей"
              description="Когда все подзадачи задачи закрыты, цикл сдаёт её на приёмку: сначала техревьюер смотрит только её код, затем продакт-менеджер решает по требованиям, которые сам написал до работы. Недостающее возвращается подзадачами той же задачи"
            />
            {acceptance.enabled ? (
              <>
                <RoleBlock
                  id={`${id}-pm`}
                  label="Продакт-менеджер"
                  description="До первой строки кода сверяет задачу с целью проекта и эталоном, пишет проверяемые требования и делит её на подзадачи (или отклоняет). Когда подзадачи закрыты, решает, готова ли задача. Две сессии на задачу плюс по одной на каждый возврат"
                  enabled={acceptance.pm.enabled}
                  maxReturns={acceptance.pm.maxReturns}
                  onEnabled={enabled => setAcceptance({ pm: { ...acceptance.pm, enabled } })}
                  onMaxReturns={maxReturns =>
                    setAcceptance({ pm: { ...acceptance.pm, maxReturns } })
                  }>
                  <QueueModelsEditor
                    config={config}
                    models={acceptance.pm.models}
                    title="Модели продакт-менеджера по очереди"
                    role="продакт-менеджер"
                    firstLabel="работает первым"
                    onChange={models => setAcceptance({ pm: { ...acceptance.pm, models } })}
                  />
                </RoleBlock>
                <RoleBlock
                  id={`${id}-tech`}
                  label="Техревью задачи"
                  description="Ревьюер из «Ревью кода» (его очередь, модели, порог и правила) смотрит только коммиты задачи, в повторном круге — только новые. Пока он находит важное, продакт-менеджер не тратит сессию"
                  enabled={acceptance.techReview.enabled}
                  maxReturns={acceptance.techReview.maxReturns}
                  onEnabled={enabled =>
                    setAcceptance({ techReview: { ...acceptance.techReview, enabled } })
                  }
                  onMaxReturns={maxReturns =>
                    setAcceptance({ techReview: { ...acceptance.techReview, maxReturns } })
                  }
                />
                {!acceptance.pm.enabled && !acceptance.techReview.enabled ? (
                  <p className="text-[12.5px] text-warn">
                    Оба проверяющих выключены: принимать некому, приёмка не идёт.
                  </p>
                ) : null}
                <p className="text-[12.5px] leading-relaxed text-text-3">
                  У каждого свой счётчик возвратов: технические доработки не съедают круги
                  продакт-менеджера. Исчерпал круги техревьюер — его замечания решает
                  продакт-менеджер; исчерпал продакт-менеджер — задача с причиной уходит в
                  заблокированные, и цикл берётся за следующую.
                </p>
                <Field
                  label="Аспекты качества"
                  hint="По каждому продакт-менеджер выносит суждение: интерфейс, логика, надёжность — что важно в этом проекте">
                  <TextList
                    label="Аспекты"
                    items={acceptance.aspects}
                    defaults={DEFAULT_ACCEPTANCE_ASPECTS}
                    placeholder="Например: доступность с клавиатуры, мобильная вёрстка"
                    onChange={aspects => setAcceptance({ aspects })}
                  />
                </Field>
                <Field
                  label="Эталон и критерии"
                  hint="С чем сверять и что обязательно: оригинал, который повторяете, макеты, ТЗ, пути к документации. Пусто — только слои и аспекты"
                  htmlFor={`${id}-criteria`}>
                  <Textarea
                    id={`${id}-criteria`}
                    rows={4}
                    value={acceptance.criteria}
                    placeholder="Например: сверяй с макетами в docs/design и с поведением в docs/spec.md; окно должно открываться из главного меню"
                    onChange={event => setAcceptance({ criteria: event.target.value })}
                  />
                </Field>
              </>
            ) : null}
          </div>
        </>
      ) : null}
      <Field label="Кто ставит новые задачи">
        <ChoiceCards
          label="Кто ставит новые задачи"
          value={workflow.newTasks}
          options={NEW_TASK_OPTIONS}
          onChange={newTasks => set({ newTasks })}
        />
      </Field>
      {workflow.newTasks === 'human' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">
          Ревью кода и приёмка по-прежнему ставят найденное в бэклог, если включены. Кнопка
          «Спланировать задачи» тоже работает: это твоё решение.
        </p>
      ) : null}
    </div>
  );
}

const BROWSER_OPTIONS: { value: BrowserMode; title: string; about: string }[] = [
  {
    value: 'tagged',
    title: 'По меткам',
    about: 'Задачам с меткой, у которой включён браузер, например [ui]',
  },
  {
    value: 'always',
    title: 'Всегда',
    about:
      'Каждой задаче и починке. Сессии чуть дороже: описания инструментов браузера в каждом запросе',
  },
  { value: 'never', title: 'Никогда', about: 'Даже задачам с меткой: проверка только командами' },
];

type BrowserCheck =
  { kind: 'idle' } | { kind: 'running' } | { kind: 'done'; connected: boolean; detail: string };

// Браузер Claude in Chrome: кому он достаётся и видит ли его фоновая сессия прямо сейчас
export function BrowserEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const [check, setCheck] = useState<BrowserCheck>({ kind: 'idle' });
  const claudeInQueue =
    config.agent.provider === 'claude' ||
    config.agent.fallbacks.some(fallback => fallback.provider === 'claude');
  const run = (): void => {
    setCheck({ kind: 'running' });
    call('app.checkBrowser', null)
      .then(result => setCheck({ kind: 'done', ...result }))
      .catch((error: unknown) =>
        setCheck({ kind: 'done', connected: false, detail: errorText(error) }),
      );
  };
  return (
    <div className="flex flex-col gap-5">
      <ChoiceCards
        label="Кому браузер"
        value={config.browser.mode}
        options={BROWSER_OPTIONS}
        onChange={mode => patch(current => ({ ...current, browser: { mode } }))}
      />
      {!claudeInQueue ? (
        <p className="text-[12.5px] text-warn">
          Браузер есть только у Claude Code: в очереди агентов проекта его нет.
        </p>
      ) : null}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
        <div className="flex items-center justify-between gap-4">
          <p className="text-[13px] leading-relaxed text-text-2">
            Сессии цикла запускают Claude Code с флагом <span className="font-mono">--chrome</span>.
            Браузер работает, только если Chrome открыт, расширение Claude in Chrome установлено и
            вошло в тот же аккаунт claude.ai, что и Claude Code.
          </p>
          <Button
            icon={Globe}
            busy={check.kind === 'running'}
            onClick={run}
            title="Короткая сессия haiku: меньше цента">
            Проверить
          </Button>
        </div>
        {check.kind === 'done' ? (
          <p className={`text-[13px] ${check.connected ? 'text-ok' : 'text-fail'}`}>
            {check.connected ? check.detail : `Не подключён: ${check.detail}`}
          </p>
        ) : null}
        {check.kind === 'done' && !check.connected ? (
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-[12.5px] text-text-2">
            <li>Открой Chrome (цикл не запускает его сам).</li>
            <li>Нажми на значок Claude в панели расширений и войди тем же аккаунтом.</li>
            <li>Если расширение только что поставлено — перезапусти Chrome и проверь снова.</li>
          </ol>
        ) : null}
      </div>
    </div>
  );
}
