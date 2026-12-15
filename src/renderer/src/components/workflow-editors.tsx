import { Globe, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import {
  CONTENT_SCOPE_LABELS,
  CONTENT_SCOPES,
  DEFAULT_ACCEPTANCE_ASPECTS,
  DEFAULT_DELIVERY_LAYERS,
  pmActive,
  REVIEW_SEVERITIES,
  SEVERITY_INHERIT,
  taskAuthor,
} from '@shared/project-config';
import type {
  AcceptancePmSettings,
  AcceptanceTechReviewSettings,
  BrowserMode,
  ContentScope,
  DeliveryMode,
  NewTaskSource,
  PmCheck,
  PmScope,
  PmStrictness,
  ProjectConfig,
  TechReviewScope,
  WorkflowSettings,
} from '@shared/project-config';

import { call, errorText } from '../lib/api';
import { SEVERITY_CHOICES } from '../lib/vocabulary';

import { QueueModelsEditor } from './config-editors';
import { Button, ChoiceCards, Field, IconButton, Input, Select, Switch, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

const MAX_ITEMS = 12;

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
    value: 'pm',
    title: 'Продакт-менеджер',
    about:
      'Планирует на пустом бэклоге по цели проекта и эталону. Агент только делит текущую задачу на части',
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
const TECH_SEVERITIES = [SEVERITY_INHERIT, ...REVIEW_SEVERITIES] as const;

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

const PM_SCOPE_OPTIONS: { value: PmScope; title: string; about: string }[] = [
  {
    value: 'task',
    title: 'Сделанное в задаче',
    about: 'Её требования и её код. Что было до задачи и не менялось, не оценивает',
  },
  {
    value: 'flow',
    title: 'Сценарий целиком',
    about:
      'Проходит возможность от входа до результата, вместе со старыми частями: сломанное в сценарии вернёт, даже если задача его не трогала',
  },
];

const PM_CHECK_OPTIONS: { value: PmCheck; title: string; about: string }[] = [
  {
    value: 'auto',
    title: 'Как получится',
    about: 'Вживую в браузере, если он доступен сессии, иначе по коду',
  },
  {
    value: 'code',
    title: 'По коду',
    about: 'Без запуска приложения и браузера: дешевле и быстрее',
  },
  {
    value: 'live',
    title: 'Только вживую',
    about: 'Запускает и протыкивает. Не смог проверить вживую — не принимает',
  },
];

const PM_STRICTNESS_OPTIONS: { value: PmStrictness; title: string; about: string }[] = [
  {
    value: 'complete',
    title: 'Всё недостающее',
    about: 'Возвращает всё, чего не хватает по требованиям, слоям и аспектам',
  },
  {
    value: 'blocking',
    title: 'Только блокирующее',
    about: 'Нарушенные требования и поломки. Мелкие недочёты отмечает и принимает',
  },
];

const TECH_SCOPE_OPTIONS: { value: TechReviewScope; title: string; about: string }[] = [
  {
    value: 'round',
    title: 'Только новые коммиты',
    about: 'В повторном круге смотрит исправления после прошлого круга',
  },
  {
    value: 'task',
    title: 'Весь код задачи',
    about:
      'Каждый круг заново от начала задачи: дороже, но видит, как исправления легли на остальное',
  },
];

// Как цикл ведёт работу: доводка возможностей до конца, из чего состоит «готово», приёмка, кто ставит задачи
export function WorkflowEditor({ config, patch }: { config: ProjectConfig; patch: Patch }) {
  const id = useId();
  const workflow = config.workflow;
  const { pm, techReview } = workflow.acceptance;
  const set = (change: Partial<WorkflowSettings>): void =>
    patch(current => ({ ...current, workflow: { ...current.workflow, ...change } }));
  const setPm = (change: Partial<AcceptancePmSettings>): void =>
    set({ acceptance: { ...workflow.acceptance, pm: { ...pm, ...change } } });
  const setTech = (change: Partial<AcceptanceTechReviewSettings>): void =>
    set({ acceptance: { ...workflow.acceptance, techReview: { ...techReview, ...change } } });
  const pmAvailable = pmActive(workflow);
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
          <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
            <div className="flex flex-col gap-1">
              <h3 className="text-[14px] font-semibold">Приёмка возможностей</h3>
              <p className="text-[12.5px] leading-relaxed text-text-3">
                Когда все подзадачи закрыты, задачу проверяют включённые роли: сначала техревьюер,
                затем продакт-менеджер. Недостающее возвращается подзадачами той же задачи. Обе роли
                выключены — задача считается сделанной сразу.
              </p>
            </div>
            <RoleBlock
              id={`${id}-pm`}
              label="Продакт-менеджер"
              description="До первой строки кода сверяет задачу с целью проекта и эталоном, пишет проверяемые требования и делит её на подзадачи (или отклоняет). Когда подзадачи закрыты, решает, готова ли задача. Две сессии на задачу плюс по одной на каждый возврат"
              enabled={pm.enabled}
              maxReturns={pm.maxReturns}
              onEnabled={enabled => setPm({ enabled })}
              onMaxReturns={maxReturns => setPm({ maxReturns })}>
              <Field label="Что проверяет при сдаче">
                <ChoiceCards
                  label="Что проверяет продакт-менеджер"
                  value={pm.scope}
                  options={PM_SCOPE_OPTIONS}
                  onChange={scope => setPm({ scope })}
                />
              </Field>
              <Field
                label="Как проверяет"
                hint={
                  config.browser.mode === 'never'
                    ? 'Браузер в проекте выключен: вживую — только запуском приложения командами'
                    : 'Браузер — Claude in Chrome, настраивается в разделе «Браузер»'
                }>
                <ChoiceCards
                  label="Как проверяет продакт-менеджер"
                  value={pm.check}
                  options={PM_CHECK_OPTIONS}
                  onChange={check => setPm({ check })}
                />
              </Field>
              <Field label="Что возвращает">
                <ChoiceCards
                  label="Что возвращает продакт-менеджер"
                  value={pm.strictness}
                  options={PM_STRICTNESS_OPTIONS}
                  onChange={strictness => setPm({ strictness })}
                />
              </Field>
              <Field
                label="Аспекты качества"
                hint="По каждому продакт-менеджер выносит суждение: интерфейс, логика, надёжность — что важно в этом проекте">
                <TextList
                  label="Аспекты"
                  items={pm.aspects}
                  defaults={DEFAULT_ACCEPTANCE_ASPECTS}
                  placeholder="Например: доступность с клавиатуры, мобильная вёрстка"
                  onChange={aspects => setPm({ aspects })}
                />
              </Field>
              <Field
                label="Эталон и критерии"
                hint="С чем сверять и что обязательно: оригинал, который повторяете, макеты, ТЗ, пути к документации. Пусто — только слои и аспекты"
                htmlFor={`${id}-criteria`}>
                <Textarea
                  id={`${id}-criteria`}
                  rows={4}
                  value={pm.criteria}
                  placeholder="Например: сверяй с макетами в docs/design и с поведением в docs/spec.md; окно должно открываться из главного меню"
                  onChange={event => setPm({ criteria: event.target.value })}
                />
              </Field>
              <QueueModelsEditor
                config={config}
                models={pm.models}
                title="Модели продакт-менеджера по очереди"
                role="продакт-менеджер"
                firstLabel="работает первым"
                onChange={models => setPm({ models })}
              />
            </RoleBlock>
            <RoleBlock
              id={`${id}-tech`}
              label="Техревью задачи"
              description="Смотрит только коммиты задачи. Пока он находит важное, продакт-менеджер не тратит сессию"
              enabled={techReview.enabled}
              maxReturns={techReview.maxReturns}
              onEnabled={enabled => setTech({ enabled })}
              onMaxReturns={maxReturns => setTech({ maxReturns })}>
              <Field label="Повторный круг">
                <ChoiceCards
                  label="Что техревьюер смотрит в повторном круге"
                  value={techReview.scope}
                  options={TECH_SCOPE_OPTIONS}
                  onChange={scope => setTech({ scope })}
                />
              </Field>
              <Field
                label="Что возвращает"
                hint="Находки ниже порога остаются в отчёте и не возвращают задачу"
                htmlFor={`${id}-tech-severity`}>
                <Select
                  id={`${id}-tech-severity`}
                  className="max-w-[360px]"
                  value={techReview.minSeverity}
                  onChange={event => {
                    const value = TECH_SEVERITIES.find(item => item === event.target.value);
                    if (value) setTech({ minSeverity: value });
                  }}>
                  <option value={SEVERITY_INHERIT}>
                    Как в «Ревью кода» — {SEVERITY_CHOICES[config.review.minSeverity].toLowerCase()}
                  </option>
                  {REVIEW_SEVERITIES.map(severity => (
                    <option key={severity} value={severity}>
                      {SEVERITY_CHOICES[severity]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Свои правила техревью"
                hint="Дописываются к правилам «Ревью кода», а не заменяют их. Например: в задаче не требовать тестов"
                htmlFor={`${id}-tech-rules`}>
                <Textarea
                  id={`${id}-tech-rules`}
                  rows={3}
                  value={techReview.rules}
                  onChange={event => setTech({ rules: event.target.value })}
                />
              </Field>
              <QueueModelsEditor
                config={config}
                models={techReview.models}
                inherited={config.review.models}
                inheritedLabel="как в «Ревью кода»"
                title="Модели техревьюера по очереди"
                role="техревью"
                firstLabel="проверяет первым"
                onChange={models => setTech({ models })}
              />
            </RoleBlock>
            <p className="text-[12.5px] leading-relaxed text-text-3">
              У каждой роли свой счётчик возвратов: технические доработки не съедают круги
              продакт-менеджера. Исчерпал круги техревьюер — его замечания решает продакт-менеджер;
              исчерпал продакт-менеджер — задача с причиной уходит в заблокированные, и цикл берётся
              за следующую.
            </p>
          </div>
        </>
      ) : null}
      <Field label="Кто ставит новые задачи">
        <ChoiceCards
          label="Кто ставит новые задачи"
          value={workflow.newTasks}
          options={NEW_TASK_OPTIONS.map(option =>
            option.value === 'pm' && !pmAvailable
              ? {
                  ...option,
                  disabled: workflow.newTasks !== 'pm',
                  about: 'Нужен продакт-менеджер: режим «Доводить до конца» и роль в приёмке',
                }
              : option,
          )}
          onChange={newTasks => set({ newTasks })}
        />
      </Field>
      {workflow.newTasks === 'pm' && !pmAvailable ? (
        <p className="text-[12.5px] text-warn">
          Продакт-менеджер выключен: пока его нет, задачи ставит агент.
        </p>
      ) : null}
      {taskAuthor(workflow) === 'pm' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">
          Продакт-менеджер планирует своей моделью, когда бэклог опустел, и по кнопке «Спланировать
          задачи». Агент только делит текущую задачу на части, а идеи записывает в analysis.md —
          продакт-менеджер их прочтёт.
        </p>
      ) : null}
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
