import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { AppSettings, CustomAgentPreset } from '@shared/api';
import { THEMES } from '@shared/themes';
import type { ThemeId } from '@shared/themes';
import { isNewerVersion } from '@shared/version';

import {
  AGENT_TEXT,
  CustomLimitFields,
  probeText,
  useCommandProbe,
} from '../components/config-editors';
import { ScreenHeader } from '../components/shell';
import { TelegramSection } from '../components/telegram-settings';
import { Banner, Button, Field, IconButton, Input, Kbd, Switch } from '../components/ui';
import { call, errorText } from '../lib/api';
import { keys, useAction, useEnvironment, useSettings, useUpdate } from '../lib/queries';

export function AppSettingsScreen() {
  const search = useSearch({ from: '/_app/settings' });
  const navigate = useNavigate({ from: '/settings' });
  const advanced = search.mode === 'advanced';
  const settings = useSettings();
  const environment = useEnvironment();
  const save = useAction('app.updateSettings', () => [keys.settings, keys.environment]);
  const [draft, setDraft] = useState<AppSettings | null>(null);
  const client = useQueryClient();
  // Тема применяется и сохраняется сразу по клику: берутся сохранённые настройки, а не черновик,
  // чтобы несохранённые правки других полей не ушли вместе с ней
  const saveTheme = useMutation({
    mutationFn: (theme: AppSettings['theme']) => {
      if (!settings.data) throw new Error('Настройки ещё не загружены');
      return call('app.updateSettings', { ...settings.data, theme });
    },
    onMutate: theme => {
      client.setQueryData<AppSettings>(keys.settings, current =>
        current ? { ...current, theme } : current,
      );
      setDraft(current => (current ? { ...current, theme } : current));
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.settings }),
  });
  useEffect(() => {
    if (settings.data && draft === null) setDraft(settings.data);
  }, [settings.data, draft]);
  if (!draft) return null;
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings.data);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScreenHeader title={advanced ? 'Расширенные настройки' : 'Настройки приложения'} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-8 px-8 py-7">
          {advanced ? (
            <>
              <button
                type="button"
                onClick={() => void navigate({ search: {} })}
                className="flex items-center gap-1.5 self-start text-[13px] text-text-2 hover:text-text">
                <ArrowLeft className="size-4" aria-hidden />
                Основные настройки
              </button>
              <section className="flex flex-col gap-3" aria-labelledby="envinfo-title">
                <h2 id="envinfo-title" className="text-[15px] font-semibold">
                  Окружение
                </h2>
                <p className="text-[13px] text-text-2">
                  Что видит приложение: git и PATH логин-оболочки, по которому ищутся агенты и
                  команды проверок.
                </p>
                {environment.data ? (
                  <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border border-line bg-raised p-4 text-[13px]">
                    <dt className="text-text-3">Git</dt>
                    <dd className="font-mono">{environment.data.gitVersion ?? 'не найден'}</dd>
                    <dt className="text-text-3">PATH</dt>
                    <dd>
                      <details>
                        <summary className="cursor-pointer text-[12.5px] text-text-2 hover:text-text">
                          {environment.data.shellPath.split(/[:;]/).length} путей — показать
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
                aria-labelledby="tray-title">
                <h2 id="tray-title" className="text-[15px] font-semibold">
                  Строка меню
                </h2>
                <Switch
                  id="tray"
                  checked={draft.keepRunningInTray}
                  onChange={value => setDraft({ ...draft, keepRunningInTray: value })}
                  label="Оставаться в строке меню"
                  description="Закрытое окно не завершает приложение; работающие циклы не останавливаются в любом случае"
                />
              </section>
              <section
                className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5"
                aria-labelledby="mini-title">
                <div className="flex items-center justify-between">
                  <h2 id="mini-title" className="text-[15px] font-semibold">
                    Мини-окно
                  </h2>
                  <Button size="sm" onClick={() => void call('app.toggleMini', null)}>
                    Открыть или закрыть
                  </Button>
                </div>
                <Switch
                  id="mini-enabled"
                  checked={draft.miniWindow.enabled}
                  onChange={value =>
                    setDraft({ ...draft, miniWindow: { ...draft.miniWindow, enabled: value } })
                  }
                  label="Открывать при запуске"
                  description="Маленькое окно со статусом циклов; ещё оно открывается из меню значка"
                />
                <Switch
                  id="mini-top"
                  checked={draft.miniWindow.alwaysOnTop}
                  onChange={value =>
                    setDraft({ ...draft, miniWindow: { ...draft.miniWindow, alwaysOnTop: value } })
                  }
                  label="Поверх других окон"
                />
              </section>
              <section className="flex flex-col gap-3" aria-labelledby="data-title">
                <h2 id="data-title" className="text-[15px] font-semibold">
                  Данные приложения
                </h2>
                <p className="text-[13px] text-text-2">
                  База истории, сокет командной строки и настройки лежат в папке данных. Файлы
                  проектов — в их папках .autopilot.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void call('app.openDataFolder', null)}>
                    Открыть папку данных
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={!draft.onboarded && draft.dismissedHints.length === 0}
                    onClick={() => save.mutate({ ...draft, onboarded: false, dismissedHints: [] })}>
                    Показать чек-лист и подсказки снова
                  </Button>
                </div>
              </section>
              <section className="flex flex-col gap-2" aria-labelledby="cli-title">
                <h2 id="cli-title" className="text-[15px] font-semibold">
                  Командная строка
                </h2>
                <p className="text-[13.5px] leading-relaxed text-text-2">
                  Пока приложение запущено, циклом можно управлять из терминала:{' '}
                  <Kbd>autopilot status</Kbd> <Kbd>autopilot start royalis</Kbd>{' '}
                  <Kbd>autopilot stop royalis</Kbd>. Проект называется именем или путём к папке.
                </p>
              </section>
            </>
          ) : (
            <>
              <section className="flex flex-col gap-4" aria-labelledby="env-title">
                <h2 id="env-title" className="text-[15px] font-semibold">
                  Агенты
                </h2>
                {(['claude', 'codex', 'opencode'] as const).map(provider => {
                  const found = environment.data?.agents.find(agent => agent.provider === provider);
                  return (
                    <Field
                      key={provider}
                      label={AGENT_TEXT[provider].name}
                      htmlFor={`agent-${provider}`}
                      hint={
                        found === undefined
                          ? 'Проверяю…'
                          : found.version
                            ? `Найден: ${found.version}`
                            : 'Не найден: имя в PATH или полный путь к CLI'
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
              <section className="flex flex-col gap-3" aria-labelledby="theme-title">
                <h2 id="theme-title" className="text-[15px] font-semibold">
                  Оформление
                </h2>
                <ThemePicker value={draft.theme} onChange={theme => saveTheme.mutate(theme)} />
              </section>
              <section
                className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5"
                aria-labelledby="notify-title">
                <h2 id="notify-title" className="text-[15px] font-semibold">
                  Уведомления
                </h2>
                <Switch
                  id="notify-failure"
                  checked={draft.notifyOnFailure}
                  onChange={value => setDraft({ ...draft, notifyOnFailure: value })}
                  label="Уведомлять об откатах"
                  description="Системное уведомление, когда итерация откатилась"
                />
                <Switch
                  id="notify-stop"
                  checked={draft.notifyOnStop}
                  onChange={value => setDraft({ ...draft, notifyOnStop: value })}
                  label="Уведомлять об остановке цикла"
                  description="В том числе после неудач подряд и падения"
                />
                <Switch
                  id="notify-report"
                  checked={draft.notifyRunReport}
                  onChange={value => setDraft({ ...draft, notifyRunReport: value })}
                  label="Отчёт в конце запуска"
                  description="Короткая сводка в уведомлении: итерации, откаты, расход. Без модели и без токенов"
                />
                <Switch
                  id="check-updates"
                  checked={draft.checkUpdates}
                  onChange={value => setDraft({ ...draft, checkUpdates: value })}
                  label="Сообщать о новой версии"
                  description="При запуске и раз в 30 минут приложение смотрит, не собран ли новый релиз; новая версия — уведомление и ссылка на релиз в боковой панели"
                />
                <UpdateCheck />
              </section>
              <TelegramSection draft={draft} setDraft={setDraft} />
              <DigestSection draft={draft} setDraft={setDraft} />
              <button
                type="button"
                onClick={() => void navigate({ search: { mode: 'advanced' } })}
                className="flex items-center justify-between rounded-lg border border-line bg-raised px-5 py-4 text-left transition-colors hover:border-line-strong">
                <span>
                  <span className="block text-[14px] font-semibold">Расширенные настройки</span>
                  <span className="block text-[12.5px] text-text-3">
                    Окружение и PATH, строка меню, мини-окно, данные приложения, командная строка
                  </span>
                </span>
                <ArrowRight className="size-4 text-text-3" aria-hidden />
              </button>
            </>
          )}
          {save.error ? (
            <Banner tone="fail" title="Не сохранилось">
              {errorText(save.error)}
            </Banner>
          ) : null}
          {dirty ? (
            <div className="sticky bottom-4 flex items-center justify-between gap-4 rounded-xl border border-line bg-raised px-5 py-3 shadow-pop">
              <p className="text-[13px] text-text-2">Есть несохранённые изменения</p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setDraft(settings.data ?? null)}>
                  Отменить
                </Button>
                <Button variant="primary" busy={save.isPending} onClick={() => save.mutate(draft)}>
                  Сохранить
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
        Версия {state.current}
        {state.error ? (
          <span className="text-fail"> · {state.error}</span>
        ) : newer ? (
          <span className="text-ink"> · вышла {state.latest}</span>
        ) : state.checkedAt ? (
          ' · последняя'
        ) : null}
      </p>
      <div className="flex gap-2">
        {newer ? (
          <Button size="sm" onClick={() => void call('app.openRelease', null)}>
            Открыть релиз
          </Button>
        ) : null}
        <Button size="sm" busy={check.isPending} onClick={() => check.mutate()}>
          Проверить сейчас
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
        Ежедневная сводка
      </h2>
      <Switch
        id="digest-enabled"
        checked={digest.enabled}
        onChange={value => set({ enabled: value })}
        label="Присылать сводку за сутки"
        description="По всем проектам, где были итерации: в подключённый чат Telegram и на вебхук. Если компьютер спал, уйдёт при первой возможности после времени"
      />
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[13px] text-text-2">
          в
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
          с пересказом модели (центы за проект)
        </label>
      </div>
      <Field
        label="Вебхук"
        htmlFor="digest-webhook"
        hint="https адрес: сводка уйдёт JSON-ом с полями text и content (Slack, Discord, свой сервер)">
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
          Отправить сейчас
        </Button>
        {sendNow.isSuccess ? (
          <span className="text-[13px] text-ok">Отправлено в каналов: {sendNow.data.sent}</span>
        ) : null}
        {sendNow.error ? (
          <span className="text-[13px] text-fail">{errorText(sendNow.error)}</span>
        ) : null}
      </div>
      <p className="text-[12.5px] text-text-3">
        Отправка сейчас берёт сохранённые настройки: сначала сохрани изменения.
      </p>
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
        <p className="text-[13.5px] font-medium">Свои агенты</p>
        <p className="text-[12.5px] text-text-3">
          Любой CLI, который принимает промпт на stdin и пишет ответ в stdout. Сохранённый здесь
          агент выбирается в проекте основным или запасным.
        </p>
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
              name: `Агент ${agents.length + 1}`,
              command: '',
              args: ['{model}'],
              limitPattern: '',
              limitExitCodes: [],
            },
          ])
        }>
        Добавить агента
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
      <Field label="Имя" htmlFor={`preset-${agent.id}-name`}>
        <Input
          id={`preset-${agent.id}-name`}
          value={agent.name}
          onChange={event => onChange({ name: event.target.value })}
        />
      </Field>
      <Field
        label="Команда"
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
        label="Аргументы"
        htmlFor={`preset-${agent.id}-args`}
        hint="Подстановки {model}, {effort}, {cwd}">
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
        label={`Убрать агента ${agent.name}`}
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
      aria-label="Тема">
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
            <span className="text-[13px] font-semibold">{theme.label}</span>
            <span className="text-[11.5px] leading-snug text-text-3">{theme.about}</span>
          </span>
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
