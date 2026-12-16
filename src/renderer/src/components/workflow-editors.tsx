import { Globe, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Trans } from 'react-i18next';

import {
  CONTENT_SCOPES,
  contentScopeLabel,
  defaultAcceptanceAspects,
  defaultDeliveryLayers,
  HUMAN_CHECK_SCOPES,
  HUMAN_CHECK_WAITS,
  PLAN_EDIT_MODES,
  pmActive,
  REVIEW_SEVERITIES,
  SEVERITY_INHERIT,
  taskAuthor,
} from '@shared/project-config';
import type {
  AcceptancePmSettings,
  AcceptanceTechReviewSettings,
  BrowserMode,
  DeliveryMode,
  HumanCheckScope,
  HumanCheckWait,
  NewTaskSource,
  PlanEditMode,
  PmCheck,
  PmScope,
  PmStrictness,
  ProjectConfig,
  TechReviewScope,
  WorkflowSettings,
} from '@shared/project-config';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { severityLabel } from '../lib/vocabulary';

import { QueueModelsEditor } from './config-editors';
import { HowItWorks } from './how-it-works';
import { Button, ChoiceCards, Field, IconButton, Input, Select, Switch, Textarea } from './ui';

type Patch = (change: (config: ProjectConfig) => ProjectConfig) => void;

const MAX_ITEMS = 12;

function deliveryOptions(): { value: DeliveryMode; title: string; about: string }[] {
  return [
    {
      value: 'iterative',
      title: t('editors:delivery.iterative.title'),
      about: t('editors:delivery.iterative.about'),
    },
    {
      value: 'complete',
      title: t('editors:delivery.complete.title'),
      about: t('editors:delivery.complete.about'),
    },
  ];
}

function newTaskOptions(): { value: NewTaskSource; title: string; about: string }[] {
  return [
    {
      value: 'agent',
      title: t('editors:newTasks.agent.title'),
      about: t('editors:newTasks.agent.about'),
    },
    {
      value: 'pm',
      title: t('editors:newTasks.pm.title'),
      about: t('editors:newTasks.pm.about'),
    },
    {
      value: 'human',
      title: t('editors:newTasks.human.title'),
      about: t('editors:newTasks.human.about'),
    },
  ];
}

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
              label={t('editors:wf.remove', { item })}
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
          aria-label={t('editors:wf.addTo', { label })}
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
          {t('editors:wf.add')}
        </Button>
      </div>
      {items.join('\n') !== defaults.join('\n') ? (
        <button
          type="button"
          className="self-start text-[12.5px] text-ink hover:underline"
          onClick={() => onChange(defaults)}>
          {t('editors:wf.reset')}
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
            label={t('editors:wf.returns')}
            hint={t('editors:wf.returnsHint')}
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

function pmScopeOptions(): { value: PmScope; title: string; about: string }[] {
  return [
    {
      value: 'task',
      title: t('editors:pmScope.task.title'),
      about: t('editors:pmScope.task.about'),
    },
    {
      value: 'flow',
      title: t('editors:pmScope.flow.title'),
      about: t('editors:pmScope.flow.about'),
    },
  ];
}

function pmCheckOptions(): { value: PmCheck; title: string; about: string }[] {
  return [
    {
      value: 'auto',
      title: t('editors:pmCheck.auto.title'),
      about: t('editors:pmCheck.auto.about'),
    },
    {
      value: 'code',
      title: t('editors:pmCheck.code.title'),
      about: t('editors:pmCheck.code.about'),
    },
    {
      value: 'live',
      title: t('editors:pmCheck.live.title'),
      about: t('editors:pmCheck.live.about'),
    },
  ];
}

function pmStrictnessOptions(): { value: PmStrictness; title: string; about: string }[] {
  return [
    {
      value: 'complete',
      title: t('editors:pmStrictness.complete.title'),
      about: t('editors:pmStrictness.complete.about'),
    },
    {
      value: 'blocking',
      title: t('editors:pmStrictness.blocking.title'),
      about: t('editors:pmStrictness.blocking.about'),
    },
  ];
}

function techScopeOptions(): { value: TechReviewScope; title: string; about: string }[] {
  return [
    {
      value: 'round',
      title: t('editors:techScope.round.title'),
      about: t('editors:techScope.round.about'),
    },
    {
      value: 'task',
      title: t('editors:techScope.task.title'),
      about: t('editors:techScope.task.about'),
    },
  ];
}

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
      <Field label={t('editors:wf.delivery')}>
        <ChoiceCards
          label={t('editors:wf.delivery')}
          value={workflow.delivery}
          options={deliveryOptions()}
          onChange={delivery => set({ delivery })}
        />
      </Field>
      {workflow.delivery === 'complete' ? (
        <>
          <Field label={t('editors:wf.done')} hint={t('editors:wf.doneHint')}>
            <TextList
              label={t('editors:wf.layers')}
              items={workflow.layers}
              defaults={defaultDeliveryLayers()}
              placeholder={t('editors:wf.layersPlaceholder')}
              onChange={layers => set({ layers })}
            />
          </Field>
          <Field label={t('editors:wf.content')} hint={t('editors:wf.contentHint')}>
            <ChoiceCards
              label={t('editors:wf.content')}
              value={workflow.content}
              options={CONTENT_SCOPES.map(scope => ({
                value: scope,
                title: contentScopeLabel(scope),
                about: t(`editors:contentAbout.${scope}`),
              }))}
              onChange={content => set({ content })}
            />
          </Field>
          <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-4">
            <div className="flex flex-col gap-1">
              <h3 className="text-[14px] font-semibold">{t('editors:wf.acceptance')}</h3>
              <p className="text-[12.5px] leading-relaxed text-text-3">
                {t('editors:wf.acceptanceAbout')}
              </p>
            </div>
            <RoleBlock
              id={`${id}-pm`}
              label={t('editors:wf.pm')}
              description={t('editors:wf.pmAbout')}
              enabled={pm.enabled}
              maxReturns={pm.maxReturns}
              onEnabled={enabled => setPm({ enabled })}
              onMaxReturns={maxReturns => setPm({ maxReturns })}>
              <Field label={t('editors:wf.pmScope')}>
                <ChoiceCards
                  label={t('editors:wf.pmScopeLabel')}
                  value={pm.scope}
                  options={pmScopeOptions()}
                  onChange={scope => setPm({ scope })}
                />
              </Field>
              <Field
                label={t('editors:wf.pmCheck')}
                hint={
                  config.browser.mode === 'never'
                    ? t('editors:wf.browserOff')
                    : t('editors:wf.browserOn')
                }>
                <ChoiceCards
                  label={t('editors:wf.pmCheckLabel')}
                  value={pm.check}
                  options={pmCheckOptions()}
                  onChange={check => setPm({ check })}
                />
              </Field>
              <Field label={t('editors:wf.returnsWhat')}>
                <ChoiceCards
                  label={t('editors:wf.pmStrictnessLabel')}
                  value={pm.strictness}
                  options={pmStrictnessOptions()}
                  onChange={strictness => setPm({ strictness })}
                />
              </Field>
              <Field label={t('editors:wf.aspects')} hint={t('editors:wf.aspectsHint')}>
                <TextList
                  label={t('editors:wf.aspectsLabel')}
                  items={pm.aspects}
                  defaults={defaultAcceptanceAspects()}
                  placeholder={t('editors:wf.aspectsPlaceholder')}
                  onChange={aspects => setPm({ aspects })}
                />
              </Field>
              <Field
                label={t('editors:wf.criteria')}
                hint={t('editors:wf.criteriaHint')}
                htmlFor={`${id}-criteria`}>
                <Textarea
                  id={`${id}-criteria`}
                  rows={4}
                  value={pm.criteria}
                  placeholder={t('editors:wf.criteriaPlaceholder')}
                  onChange={event => setPm({ criteria: event.target.value })}
                />
              </Field>
              <QueueModelsEditor
                config={config}
                models={pm.models}
                title={t('editors:wf.pmModels')}
                role={t('editors:wf.pmRole')}
                firstLabel={t('editors:wf.pmFirst')}
                onChange={models => setPm({ models })}
              />
            </RoleBlock>
            <RoleBlock
              id={`${id}-tech`}
              label={t('editors:wf.tech')}
              description={t('editors:wf.techAbout')}
              enabled={techReview.enabled}
              maxReturns={techReview.maxReturns}
              onEnabled={enabled => setTech({ enabled })}
              onMaxReturns={maxReturns => setTech({ maxReturns })}>
              <Field label={t('editors:wf.techRound')}>
                <ChoiceCards
                  label={t('editors:wf.techRoundLabel')}
                  value={techReview.scope}
                  options={techScopeOptions()}
                  onChange={scope => setTech({ scope })}
                />
              </Field>
              <Field
                label={t('editors:wf.returnsWhat')}
                hint={t('editors:wf.techSeverityHint')}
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
                    {t('editors:wf.inherit', {
                      severity: severityLabel(config.review.minSeverity).toLowerCase(),
                    })}
                  </option>
                  {REVIEW_SEVERITIES.map(severity => (
                    <option key={severity} value={severity}>
                      {severityLabel(severity)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t('editors:wf.techRules')}
                hint={t('editors:wf.techRulesHint')}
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
                inheritedLabel={t('editors:wf.inherited')}
                title={t('editors:wf.techModels')}
                role={t('editors:wf.techRole')}
                firstLabel={t('editors:wf.techFirst')}
                onChange={models => setTech({ models })}
              />
            </RoleBlock>
            <p className="text-[12.5px] leading-relaxed text-text-3">
              {t('editors:wf.returnsAbout')}
            </p>
          </div>
        </>
      ) : null}
      <Field label={t('editors:wf.newTasks')}>
        <ChoiceCards
          label={t('editors:wf.newTasks')}
          value={workflow.newTasks}
          options={newTaskOptions().map(option =>
            option.value === 'pm' && !pmAvailable
              ? {
                  ...option,
                  disabled: workflow.newTasks !== 'pm',
                  about: t('editors:wf.pmNeeded'),
                }
              : option,
          )}
          onChange={newTasks => set({ newTasks })}
        />
      </Field>
      {workflow.newTasks === 'pm' && !pmAvailable ? (
        <p className="text-[12.5px] text-warn">{t('editors:wf.pmOff')}</p>
      ) : null}
      {taskAuthor(workflow) === 'pm' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">{t('editors:wf.pmPlans')}</p>
      ) : null}
      {workflow.newTasks === 'human' ? (
        <p className="text-[12.5px] leading-relaxed text-text-3">{t('editors:wf.humanNote')}</p>
      ) : (
        <Field label={t('editors:wf.planEdits')} hint={t('editors:wf.planEditsHint')}>
          <ChoiceCards<PlanEditMode>
            label={t('editors:wf.planEdits')}
            value={workflow.planEdits}
            options={PLAN_EDIT_MODES.map(mode => ({
              value: mode,
              title: t(`editors:planEdits.${mode}.title`),
              about: t(`editors:planEdits.${mode}.about`),
            }))}
            onChange={planEdits => set({ planEdits })}
          />
        </Field>
      )}
    </div>
  );
}

function browserOptions(): { value: BrowserMode; title: string; about: string }[] {
  return [
    {
      value: 'tagged',
      title: t('editors:browser.tagged.title'),
      about: t('editors:browser.tagged.about'),
    },
    {
      value: 'always',
      title: t('editors:browser.always.title'),
      about: t('editors:browser.always.about'),
    },
    {
      value: 'never',
      title: t('editors:browser.never.title'),
      about: t('editors:browser.never.about'),
    },
  ];
}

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
        label={t('editors:wf.browserWho')}
        value={config.browser.mode}
        options={browserOptions()}
        onChange={mode => patch(current => ({ ...current, browser: { mode } }))}
      />
      {!claudeInQueue ? (
        <p className="text-[12.5px] text-warn">{t('editors:wf.claudeOnly')}</p>
      ) : null}
      <div className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-4">
        <div className="flex items-center justify-between gap-4">
          <p className="text-[13px] leading-relaxed text-text-2">
            <Trans
              t={t}
              i18nKey="editors:wf.browserAbout"
              components={{ code: <span className="font-mono" /> }}
            />
          </p>
          <Button
            icon={Globe}
            busy={check.kind === 'running'}
            onClick={run}
            title={t('editors:wf.checkTitle')}>
            {t('editors:wf.check')}
          </Button>
        </div>
        {check.kind === 'done' ? (
          <p className={`text-[13px] ${check.connected ? 'text-ok' : 'text-fail'}`}>
            {check.connected
              ? check.detail
              : t('editors:wf.notConnected', { detail: check.detail })}
          </p>
        ) : null}
        {check.kind === 'done' && !check.connected ? (
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-[12.5px] text-text-2">
            <li>{t('editors:wf.step1')}</li>
            <li>{t('editors:wf.step2')}</li>
            <li>{t('editors:wf.step3')}</li>
          </ol>
        ) : null}
      </div>
    </div>
  );
}

// Проверка сделанных задач человеком: каким задачам она нужна и что цикл делает, пока задача ждёт решения
export function HumanCheckEditor({
  config,
  patch,
}: {
  config: ProjectConfig;
  patch: (change: (config: ProjectConfig) => ProjectConfig) => void;
}) {
  const settings = config.workflow.humanCheck;
  const set = (change: Partial<typeof settings>): void =>
    patch(current => ({
      ...current,
      workflow: {
        ...current.workflow,
        humanCheck: { ...current.workflow.humanCheck, ...change },
      },
    }));
  return (
    <div className="flex flex-col gap-6">
      <HowItWorks
        storageKey="human-check"
        title={t('editors:humanCheck.howTitle')}
        steps={[
          t('editors:humanCheck.how1'),
          t('editors:humanCheck.how2'),
          t('editors:humanCheck.how3'),
          t('editors:humanCheck.how4'),
        ]}
      />
      <Field label={t('editors:humanCheck.scope')}>
        <ChoiceCards<HumanCheckScope>
          label={t('editors:humanCheck.scope')}
          value={settings.scope}
          options={HUMAN_CHECK_SCOPES.map(scope => ({
            value: scope,
            title: t(`editors:humanCheck.scopes.${scope}.title`),
            about: t(`editors:humanCheck.scopes.${scope}.about`),
          }))}
          onChange={scope => set({ scope })}
        />
      </Field>
      <Field label={t('editors:humanCheck.wait')}>
        <ChoiceCards<HumanCheckWait>
          label={t('editors:humanCheck.wait')}
          value={settings.wait}
          options={HUMAN_CHECK_WAITS.map(wait => ({
            value: wait,
            title: t(`editors:humanCheck.waits.${wait}.title`),
            about: t(`editors:humanCheck.waits.${wait}.about`),
          }))}
          onChange={wait => set({ wait })}
        />
      </Field>
    </div>
  );
}
