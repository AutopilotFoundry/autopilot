import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, Bug, FolderGit2, GitPullRequest, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Trans } from 'react-i18next';

import type { AppSettings, CustomAgentPreset } from '@shared/api';
import { LANGUAGE_SETTINGS, LOCALE_NAMES, resolveLocale } from '@shared/i18n';
import type { LanguageSetting } from '@shared/i18n';
import { THEMES } from '@shared/themes';
import type { ThemeId } from '@shared/themes';
import { isNewerVersion } from '@shared/version';

import {
  agentText,
  CustomLimitFields,
  probeText,
  useCommandProbe,
} from '../components/config-editors';
import { ScreenHeader } from '../components/shell';
import { TelegramSection } from '../components/telegram-settings';
import { Banner, Button, Field, IconButton, Input, Kbd, Switch } from '../components/ui';
import { VideoSecretsSection } from '../components/video-secrets';
import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { keys, useAction, useEnvironment, useSettings, useUpdate } from '../lib/queries';
import { scrollToElement } from '../lib/scroll';
import type { AppSettingsSection } from '../lib/settings-index';

function appSectionAnchor(id: AppSettingsSection): string {
  return `app-settings-${id}`;
}

export function AppSettingsScreen() {
  const search = useSearch({ from: '/_app/settings' });
  const navigate = useNavigate({ from: '/settings' });
  const advanced = search.mode === 'advanced';
  const settings = useSettings();
  const environment = useEnvironment();
  const save = useAction('app.updateSettings', () => [keys.settings, keys.environment]);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const client = useQueryClient();
  // Тема и язык применяются и сохраняются сразу по клику: берутся сохранённые настройки, а не черновик,
  // чтобы несохранённые правки других полей не ушли вместе с ними
  const saveAppearance = useMutation({
    mutationFn: (change: Partial<Pick<AppSettings, 'theme' | 'language'>>) => {
      if (!settings.data) throw new Error(t('settings:notLoaded'));
      return call('app.updateSettings', { ...settings.data, ...change });
    },
    onMutate: change => {
      client.setQueryData<AppSettings>(keys.settings, current =>
        current ? { ...current, ...change } : current,
      );
      setDraft(current => (current ? { ...current, ...change } : current));
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.settings }),
  });
  useEffect(() => {
    if (settings.data && draft === null) setDraft(settings.data);
  }, [settings.data, draft]);
  // Раздел из поиска палитры встаёт в вид, когда экран отрисован
  const loaded = draft !== null;
  useEffect(() => {
    const id = search.section;
    if (!id || !loaded) return;
    requestAnimationFrame(() => {
      const target = document.getElementById(appSectionAnchor(id));
      if (target) scrollToElement(target, 'smooth');
    });
  }, [search.section, search.mode, loaded]);
  if (!draft) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings.data);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader title={advanced ? t('settings:advanced') : t('settings:title')} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-8 px-8 py-7">
          {advanced ? (
            <>
              <button
                type="button"
                onClick={() => void navigate({ search: {} })}
                className="flex items-center gap-1.5 self-start text-[13px] text-text-2 hover:text-text">
                <ArrowLeft className="size-4" aria-hidden />
                {t('settings:back')}
              </button>
              <section
                className="flex flex-col gap-3"
                id={appSectionAnchor('env')}
                aria-labelledby="envinfo-title">
                <h2 id="envinfo-title" className="text-[15px] font-semibold">
                  {t('settings:env')}
                </h2>
                <p className="text-[13px] text-text-2">{t('settings:envAbout')}</p>
                {environment.data ? (
                  <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border border-line bg-raised p-4 text-[13px]">
                    <dt className="text-text-3">Git</dt>
                    <dd className="font-mono">
                      {environment.data.gitVersion ?? t('settings:gitMissing')}
                    </dd>
                    <dt className="text-text-3">PATH</dt>
                    <dd>
                      <details>
                        <summary className="cursor-pointer text-[12.5px] text-text-2 hover:text-text">
                          {t('settings:paths', {
                            count: environment.data.shellPath.split(/[:;]/).length,
                          })}
                        </summary>
                        <p className="mt-1.5 font-mono text-[11.5px] break-all text-text-2">
                          {environment.data.shellPath}
                        </p>
                      </details>
                    </dd>
                  </dl>
                ) : null}
              </section>
              <section
                className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5"
                id={appSectionAnchor('tray')}
                aria-labelledby="tray-title">
                <h2 id="tray-title" className="text-[15px] font-semibold">
                  {t('settings:tray')}
                </h2>
                <Switch
                  id="tray"
                  checked={draft.keepRunningInTray}
                  onChange={value => setDraft({ ...draft, keepRunningInTray: value })}
                  label={t('settings:trayKeep')}
                  description={t('settings:trayKeepAbout')}
                />
              </section>
              <section
                className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5"
                id={appSectionAnchor('mini')}
                aria-labelledby="mini-title">
                <div className="flex items-center justify-between">
                  <h2 id="mini-title" className="text-[15px] font-semibold">
                    {t('settings:mini')}
                  </h2>
                  <Button size="sm" onClick={() => void call('app.toggleMini', null)}>
                    {t('settings:miniToggle')}
                  </Button>
                </div>
                <Switch
                  id="mini-enabled"
                  checked={draft.miniWindow.enabled}
                  onChange={value =>
                    setDraft({ ...draft, miniWindow: { ...draft.miniWindow, enabled: value } })
                  }
                  label={t('settings:miniStart')}
                  description={t('settings:miniStartAbout')}
                />
                <Switch
                  id="mini-top"
                  checked={draft.miniWindow.alwaysOnTop}
                  onChange={value =>
                    setDraft({ ...draft, miniWindow: { ...draft.miniWindow, alwaysOnTop: value } })
                  }
                  label={t('settings:miniTop')}
                />
              </section>
              <section
                className="flex flex-col gap-3"
                id={appSectionAnchor('data')}
                aria-labelledby="data-title">
                <h2 id="data-title" className="text-[15px] font-semibold">
                  {t('settings:data')}
                </h2>
                <p className="text-[13px] text-text-2">{t('settings:dataAbout')}</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void call('app.openDataFolder', null)}>
                    {t('settings:openData')}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={!draft.onboarded && draft.dismissedHints.length === 0}
                    onClick={() => save.mutate({ ...draft, onboarded: false, dismissedHints: [] })}>
                    {t('settings:resetHints')}
                  </Button>
                </div>
              </section>
              <section
                className="flex flex-col gap-2"
                id={appSectionAnchor('cli')}
                aria-labelledby="cli-title">
                <h2 id="cli-title" className="text-[15px] font-semibold">
                  {t('settings:cli')}
                </h2>
                <p className="text-[13.5px] leading-relaxed text-text-2">
                  <Trans
                    t={t}
                    i18nKey="settings:cliAbout"
                    components={{
                      k1: <Kbd>{null}</Kbd>,
                      k2: <Kbd>{null}</Kbd>,
                      k3: <Kbd>{null}</Kbd>,
                    }}
                  />
                </p>
              </section>
            </>
          ) : (
            <>
              <section
                className="flex flex-col gap-4"
                id={appSectionAnchor('agents')}
                aria-labelledby="env-title">
                <h2 id="env-title" className="text-[15px] font-semibold">
                  {t('settings:agents')}
                </h2>
                {(['claude', 'codex', 'opencode'] as const).map(provider => {
                  const found = environment.data?.agents.find(agent => agent.provider === provider);
                  return (
                    <Field
                      key={provider}
                      label={agentText(provider).name}
                      htmlFor={`agent-${provider}`}
                      hint={
                        found === undefined
                          ? t('settings:checking')
                          : found.version
                            ? t('settings:found', { version: found.version })
                            : t('settings:notFound')
                      }>
                      <Input
                        id={`agent-${provider}`}
                        className="font-mono text-[13px]"
                        value={draft.agentPaths[provider]}
                        onChange={event =>
                          setDraft({
                            ...draft,
                            agentPaths: { ...draft.agentPaths, [provider]: event.target.value },
                          })
                        }
                      />
                    </Field>
                  );
                })}
                <CustomAgentsLibrary
                  agents={draft.customAgents}
                  onChange={customAgents => setDraft({ ...draft, customAgents })}
                />
              </section>
              <section
                className="flex flex-col gap-3"
                id={appSectionAnchor('appearance')}
                aria-labelledby="theme-title">
                <h2 id="theme-title" className="text-[15px] font-semibold">
                  {t('settings:appearance')}
                </h2>
                <ThemePicker
                  value={draft.theme}
                  onChange={theme => saveAppearance.mutate({ theme })}
                />
              </section>
              <section
                className="flex flex-col gap-3"
                id={appSectionAnchor('language')}
                aria-labelledby="language-title">
                <div>
                  <h2 id="language-title" className="text-[15px] font-semibold">
                    {t('settings:language')}
                  </h2>
                  <p className="mt-0.5 text-[13px] text-text-2">{t('settings:languageAbout')}</p>
                </div>
                <LanguagePicker
                  value={draft.language}
                  onChange={language => saveAppearance.mutate({ language })}
                />
              </section>
              <section
                className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5"
                id={appSectionAnchor('notify')}
                aria-labelledby="notify-title">
                <h2 id="notify-title" className="text-[15px] font-semibold">
                  {t('settings:notify')}
                </h2>
                <Switch
                  id="notify-failure"
                  checked={draft.notifyOnFailure}
                  onChange={value => setDraft({ ...draft, notifyOnFailure: value })}
                  label={t('settings:notifyFailure')}
                  description={t('settings:notifyFailureAbout')}
                />
                <Switch
                  id="notify-stop"
                  checked={draft.notifyOnStop}
                  onChange={value => setDraft({ ...draft, notifyOnStop: value })}
                  label={t('settings:notifyStop')}
                  description={t('settings:notifyStopAbout')}
                />
                <Switch
                  id="notify-report"
                  checked={draft.notifyRunReport}
                  onChange={value => setDraft({ ...draft, notifyRunReport: value })}
                  label={t('settings:notifyReport')}
                  description={t('settings:notifyReportAbout')}
                />
                <Switch
                  id="check-updates"
                  checked={draft.checkUpdates}
                  onChange={value => setDraft({ ...draft, checkUpdates: value })}
                  label={t('settings:updates')}
                  description={t('settings:updatesAbout')}
                />
                <UpdateCheck />
              </section>
              <div id={appSectionAnchor('telegram')}>
                <TelegramSection draft={draft} setDraft={setDraft} />
              </div>
              <div id={appSectionAnchor('video')}>
                <VideoSecretsSection />
              </div>
              <div id={appSectionAnchor('digest')}>
                <DigestSection draft={draft} setDraft={setDraft} />
              </div>
              <ContributeSection />
              <button
                type="button"
                onClick={() => void navigate({ search: { mode: 'advanced' } })}
                className="flex items-center justify-between rounded-lg border border-line bg-raised px-5 py-4 text-left transition-colors hover:border-line-strong">
                <span>
                  <span className="block text-[14px] font-semibold">{t('settings:advanced')}</span>
                  <span className="block text-[12.5px] text-text-3">
                    {t('settings:advancedAbout')}
                  </span>
                </span>
                <ArrowRight className="size-4 text-text-3" aria-hidden />
              </button>
            </>
          )}
          {save.error ? (
            <Banner tone="fail" title={t('settings:saveFailed')}>
              {errorText(save.error)}
            </Banner>
          ) : null}
          {dirty ? (
            <div className="sticky bottom-4 flex items-center justify-between gap-4 rounded-xl border border-line bg-raised px-5 py-3 shadow-pop">
              <p className="text-[13px] text-text-2">{t('settings:unsaved')}</p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setDraft(settings.data ?? null)}>
                  {t('settings:discard')}
                </Button>
                <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(draft)}>
                  {t('settings:save')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function UpdateCheck() {
  const update = useUpdate();
  const check = useMutation({ mutationFn: () => call('app.checkUpdate', null) });
  const state = check.data ?? update.data;
  if (!state) return null;
  const newer = state.latest !== null && isNewerVersion(state.latest, state.current);
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-line bg-raised px-4 py-3">
      <p className="text-[13px] text-text-2">
        {t('settings:version', { version: state.current })}
        {state.error ? (
          <span className="text-fail"> · {state.error}</span>
        ) : newer ? (
          <span className="text-ink">{t('settings:released', { version: state.latest })}</span>
        ) : state.checkedAt ? (
          t('settings:latest')
        ) : null}
      </p>
      <div className="flex gap-2">
        {newer ? (
          <Button size="sm" onClick={() => void call('app.openRelease', null)}>
            {t('settings:openRelease')}
          </Button>
        ) : null}
        <Button size="sm" busy={check.isPending} onClick={() => check.mutate()}>
          {t('settings:checkNow')}
        </Button>
      </div>
    </div>
  );
}

function DigestSection({
  draft,
  setDraft,
}: {
  draft: AppSettings;
  setDraft: (settings: AppSettings) => void;
}) {
  const sendNow = useMutation({ mutationFn: () => call('app.sendDigestNow', null) });
  const digest = draft.digest;
  const set = (patch: Partial<AppSettings['digest']>): void =>
    setDraft({ ...draft, digest: { ...digest, ...patch } });
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5"
      aria-labelledby="digest-title">
      <h2 id="digest-title" className="text-[15px] font-semibold">
        {t('settings:digest')}
      </h2>
      <Switch
        id="digest-enabled"
        checked={digest.enabled}
        onChange={value => set({ enabled: value })}
        label={t('settings:digestOn')}
        description={t('settings:digestOnAbout')}
      />
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[13px] text-text-2">
          {t('settings:at')}
          <Input
            type="time"
            className="w-28 font-mono"
            value={digest.time}
            onChange={event => set({ time: event.target.value })}
          />
        </label>
        <label className="flex items-center gap-2 text-[13px] text-text-2">
          <input
            type="checkbox"
            className="size-4 accent-[var(--ink)]"
            checked={digest.withSummary}
            onChange={event => set({ withSummary: event.target.checked })}
          />
          {t('settings:withSummary')}
        </label>
      </div>
      <Field
        label={t('settings:webhook')}
        htmlFor="digest-webhook"
        hint={t('settings:webhookHint')}>
        <Input
          id="digest-webhook"
          className="font-mono text-[13px]"
          placeholder="https://"
          value={digest.webhookUrl ?? ''}
          onChange={event => set({ webhookUrl: event.target.value.trim() || null })}
        />
      </Field>
      <div className="flex items-center gap-3">
        <Button busy={sendNow.isPending} onClick={() => sendNow.mutate()}>
          {t('settings:sendNow')}
        </Button>
        {sendNow.isSuccess ? (
          <span className="text-[13px] text-ok">
            {t('settings:sent', { count: sendNow.data.sent })}
          </span>
        ) : null}
        {sendNow.error ? (
          <span className="text-[13px] text-fail">{errorText(sendNow.error)}</span>
        ) : null}
      </div>
      <p className="text-[12.5px] text-text-3">{t('settings:sendNowNote')}</p>
    </section>
  );
}

// Библиотека своих CLI: заводится один раз здесь, а в проектах выбирается списком основным или запасным агентом
function CustomAgentsLibrary({
  agents,
  onChange,
}: {
  agents: CustomAgentPreset[];
  onChange: (agents: CustomAgentPreset[]) => void;
}) {
  const update = (id: string, change: Partial<CustomAgentPreset>): void =>
    onChange(agents.map(agent => (agent.id === id ? { ...agent, ...change } : agent)));
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="text-[13.5px] font-medium">{t('settings:custom')}</p>
        <p className="text-[12.5px] text-text-3">{t('settings:customAbout')}</p>
      </div>
      {agents.map(agent => (
        <CustomAgentRow
          key={agent.id}
          agent={agent}
          onChange={change => update(agent.id, change)}
          onRemove={() => onChange(agents.filter(item => item.id !== agent.id))}
        />
      ))}
      <Button
        size="sm"
        variant="ghost"
        icon={Plus}
        className="self-start"
        disabled={agents.length >= 20}
        onClick={() =>
          onChange([
            ...agents,
            {
              id: crypto.randomUUID(),
              name: t('settings:agentName', { number: agents.length + 1 }),
              command: '',
              args: ['{model}'],
              limitPattern: '',
              limitExitCodes: [],
            },
          ])
        }>
        {t('settings:addAgent')}
      </Button>
    </div>
  );
}

function CustomAgentRow({
  agent,
  onChange,
  onRemove,
}: {
  agent: CustomAgentPreset;
  onChange: (change: Partial<CustomAgentPreset>) => void;
  onRemove: () => void;
}) {
  const found = useCommandProbe(agent.command);
  const failed = found === false && agent.command.trim().length > 0;
  return (
    <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto] items-start gap-3 rounded-lg border border-line bg-raised p-4">
      <Field label={t('settings:name')} htmlFor={`preset-${agent.id}-name`}>
        <Input
          id={`preset-${agent.id}-name`}
          value={agent.name}
          onChange={event => onChange({ name: event.target.value })}
        />
      </Field>
      <Field
        label={t('settings:command')}
        htmlFor={`preset-${agent.id}-command`}
        hint={failed ? undefined : probeText(found)}
        error={failed ? probeText(false) : null}>
        <Input
          id={`preset-${agent.id}-command`}
          className="font-mono text-[13px]"
          value={agent.command}
          placeholder="aider"
          onChange={event => onChange({ command: event.target.value })}
        />
      </Field>
      <Field
        label={t('settings:args')}
        htmlFor={`preset-${agent.id}-args`}
        hint={t('settings:argsHint')}>
        <Input
          id={`preset-${agent.id}-args`}
          className="font-mono text-[13px]"
          value={agent.args.join(' ')}
          placeholder="--model {model} --yes"
          onChange={event => onChange({ args: event.target.value.split(/\s+/).filter(Boolean) })}
        />
      </Field>
      <div className="col-span-3">
        <CustomLimitFields id={`preset-${agent.id}`} value={agent} onChange={onChange} />
      </div>
      <IconButton
        icon={Trash2}
        label={t('settings:removeAgent', { name: agent.name })}
        className="mt-7 hover:text-fail"
        onClick={onRemove}
      />
    </div>
  );
}

// Темы карточками в сетке, которая переносится по ширине окна. Превью рисуется токенами самой темы
// (data-theme на карточке), поэтому видно настоящие цвета, а не описание
function ThemePicker({ value, onChange }: { value: ThemeId; onChange: (theme: ThemeId) => void }) {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2.5"
      role="radiogroup"
      aria-label={t('settings:theme')}>
      {THEMES.map(theme => (
        <button
          key={theme.id}
          type="button"
          role="radio"
          aria-checked={value === theme.id}
          onClick={() => onChange(theme.id)}
          className="group flex flex-col gap-2 rounded-lg border border-line bg-raised p-2 text-left transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-line-strong aria-checked:border-ink aria-checked:ring-1 aria-checked:ring-ink">
          {theme.id === 'system' ? (
            <span className="flex overflow-hidden rounded-md">
              <ThemePreview theme="light" half />
              <ThemePreview theme="dark" half />
            </span>
          ) : (
            <span className="flex overflow-hidden rounded-md">
              <ThemePreview theme={theme.id} />
            </span>
          )}
          <span className="flex flex-col px-1 pb-0.5">
            <span className="text-[13px] font-semibold">
              {t(`settings:themes.${theme.id}.label`)}
            </span>
            <span className="text-[11.5px] leading-snug text-text-3">
              {t(`settings:themes.${theme.id}.about`)}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}

// Выбор языка: «как в системе» и языки, каждый подписан на себе самом
function LanguagePicker({
  value,
  onChange,
}: {
  value: LanguageSetting;
  onChange: (language: LanguageSetting) => void;
}) {
  // Язык, в который раскрывается «как в системе», — тем же правилом, что в главном процессе
  const systemLocale = resolveLocale('system', navigator.languages);
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('settings:language')}>
      {LANGUAGE_SETTINGS.map(language => (
        <button
          key={language}
          type="button"
          role="radio"
          aria-checked={value === language}
          onClick={() => onChange(language)}
          className="rounded-lg border border-line bg-raised px-4 py-2 text-[13px] font-medium transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:ring-1 aria-checked:ring-ink">
          {language === 'system'
            ? t('settings:languageSystemIs', { language: LOCALE_NAMES[systemLocale] })
            : LOCALE_NAMES[language]}
        </button>
      ))}
    </div>
  );
}

// Миниатюра окна в цветах темы: корпус, панель со строками текста, главная кнопка и метки состояний
function ThemePreview({ theme, half = false }: { theme: ThemeId; half?: boolean }) {
  return (
    <span
      data-theme={theme}
      aria-hidden
      className={`flex h-[72px] flex-col gap-1.5 bg-housing p-2 ${half ? 'w-1/2' : 'w-full'}`}>
      <span className="flex flex-1 flex-col justify-center gap-1 rounded bg-raised px-1.5">
        <span className="h-1 w-3/4 rounded-full bg-text" />
        <span className="h-1 w-1/2 rounded-full bg-text-3" />
      </span>
      <span className="flex items-center gap-1">
        <span className="h-2.5 w-7 rounded-sm bg-ink" />
        <span className="size-1.5 rounded-full bg-ok" />
        <span className="size-1.5 rounded-full bg-fail" />
        <span className="size-1.5 rounded-full bg-plan" />
        <span className="size-1.5 rounded-full bg-warn" />
      </span>
    </span>
  );
}

// Autopilot — открытый проект: ссылки на репозиторий, ошибки и то, как предложить свою правку
function ContributeSection() {
  return (
    <section
      id={appSectionAnchor('about')}
      className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-5"
      aria-labelledby="about-title">
      <div>
        <h2 id="about-title" className="text-[15px] font-semibold">
          {t('settings:about.title')}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-text-2">{t('settings:about.text')}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button icon={FolderGit2} onClick={() => void call('app.openLink', { link: 'repository' })}>
          GitHub
        </Button>
        <Button
          variant="ghost"
          icon={GitPullRequest}
          onClick={() => void call('app.openLink', { link: 'contributing' })}>
          {t('settings:about.contribute')}
        </Button>
        <Button
          variant="ghost"
          icon={Bug}
          onClick={() => void call('app.openLink', { link: 'issues' })}>
          {t('settings:about.issue')}
        </Button>
      </div>
    </section>
  );
}
