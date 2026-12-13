import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { AppSettings } from '@shared/api';
import { ScreenHeader } from '../components/shell';
import { Banner, Button, Field, Input, Kbd, Switch } from '../components/ui';
import { call, errorText } from '../lib/api';
import { AGENT_TEXT } from '../components/config-editors';
import { keys, useAction, useEnvironment, useSettings } from '../lib/queries';

const THEMES: { theme: AppSettings['theme']; label: string }[] = [
  { theme: 'system', label: 'Как в системе' },
  { theme: 'light', label: 'Светлая' },
  { theme: 'dark', label: 'Тёмная' },
];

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
    onMutate: (theme) => {
      client.setQueryData<AppSettings>(keys.settings, (current) => (current ? { ...current, theme } : current));
      setDraft((current) => (current ? { ...current, theme } : current));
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
      <ScreenHeader title={advanced ? "Расширенные настройки" : "Настройки приложения"} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-8 px-8 py-7">
          {advanced ? (
            <>
          <button type="button" onClick={() => void navigate({ search: {} })} className="flex items-center gap-1.5 self-start text-[13px] text-text-2 hover:text-text">
            <ArrowLeft className="size-4" aria-hidden />
            Основные настройки
          </button>
          <section className="flex flex-col gap-3" aria-labelledby="envinfo-title">
            <h2 id="envinfo-title" className="text-[15px] font-semibold">
              Окружение
            </h2>
            <p className="text-[13px] text-text-2">Что видит приложение: git и PATH логин-оболочки, по которому ищутся агенты и команды проверок.</p>
            {environment.data ? (
              <dl className="grid grid-cols-[140px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border border-line bg-raised p-4 text-[13px]">
                <dt className="text-text-3">Git</dt>
                <dd className="font-mono">{environment.data.gitVersion ?? 'не найден'}</dd>
                <dt className="text-text-3">PATH</dt>
                <dd>
                  <details>
                    <summary className="cursor-pointer text-[12.5px] text-text-2 hover:text-text">{environment.data.shellPath.split(/[:;]/).length} путей — показать</summary>
                    <p className="mt-1.5 font-mono text-[11.5px] break-all text-text-2">{environment.data.shellPath}</p>
                  </details>
                </dd>
              </dl>
            ) : null}
          </section>
          <section className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5" aria-labelledby="tray-title">
            <h2 id="tray-title" className="text-[15px] font-semibold">
              Строка меню
            </h2>
            <Switch id="tray" checked={draft.keepRunningInTray} onChange={(value) => setDraft({ ...draft, keepRunningInTray: value })} label="Оставаться в строке меню" description="Закрытое окно не завершает приложение; работающие циклы не останавливаются в любом случае" />
          </section>
          <section className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5" aria-labelledby="mini-title">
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
              onChange={(value) => setDraft({ ...draft, miniWindow: { ...draft.miniWindow, enabled: value } })}
              label="Открывать при запуске"
              description="Маленькое окно со статусом циклов; ещё оно открывается из меню значка"
            />
            <Switch
              id="mini-top"
              checked={draft.miniWindow.alwaysOnTop}
              onChange={(value) => setDraft({ ...draft, miniWindow: { ...draft.miniWindow, alwaysOnTop: value } })}
              label="Поверх других окон"
            />
          </section>
          <section className="flex flex-col gap-3" aria-labelledby="data-title">
            <h2 id="data-title" className="text-[15px] font-semibold">
              Данные приложения
            </h2>
            <p className="text-[13px] text-text-2">База истории, сокет командной строки и настройки лежат в папке данных. Файлы проектов — в их папках .ai-loop.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void call('app.openDataFolder', null)}>Открыть папку данных</Button>
              <Button variant="ghost" disabled={!draft.onboarded && draft.dismissedHints.length === 0} onClick={() => save.mutate({ ...draft, onboarded: false, dismissedHints: [] })}>
                Показать чек-лист и подсказки снова
              </Button>
            </div>
          </section>
          <section className="flex flex-col gap-2" aria-labelledby="cli-title">
            <h2 id="cli-title" className="text-[15px] font-semibold">
              Командная строка
            </h2>
            <p className="text-[13.5px] leading-relaxed text-text-2">
              Пока приложение запущено, циклом можно управлять из терминала: <Kbd>autopilot status</Kbd> <Kbd>autopilot start royalis</Kbd> <Kbd>autopilot stop royalis</Kbd>. Проект называется именем или путём к папке.
            </p>
          </section>
            </>
          ) : (
            <>
          <section className="flex flex-col gap-4" aria-labelledby="env-title">
            <h2 id="env-title" className="text-[15px] font-semibold">
              Агенты
            </h2>
            {(['claude', 'codex'] as const).map((provider) => {
              const found = environment.data?.agents.find((agent) => agent.provider === provider);
              return (
                <Field
                  key={provider}
                  label={AGENT_TEXT[provider].name}
                  htmlFor={`agent-${provider}`}
                  hint={found === undefined ? 'Проверяю…' : found.version ? `Найден: ${found.version}` : 'Не найден: имя в PATH или полный путь к CLI'}
                >
                  <Input
                    id={`agent-${provider}`}
                    className="font-mono text-[13px]"
                    value={draft.agentPaths[provider]}
                    onChange={(event) => setDraft({ ...draft, agentPaths: { ...draft.agentPaths, [provider]: event.target.value } })}
                  />
                </Field>
              );
            })}
          </section>
          <section className="flex flex-col gap-3" aria-labelledby="theme-title">
            <h2 id="theme-title" className="text-[15px] font-semibold">
              Оформление
            </h2>
            <div className="flex w-fit rounded-md border border-line bg-raised p-0.5" role="radiogroup" aria-label="Тема">
              {THEMES.map((option) => (
                <button
                  key={option.theme}
                  type="button"
                  role="radio"
                  aria-checked={draft.theme === option.theme}
                  onClick={() => saveTheme.mutate(option.theme)}
                  className="rounded px-3 py-1.5 text-[13px] text-text-2 aria-checked:bg-sunken aria-checked:font-medium aria-checked:text-text"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </section>
          <section className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5" aria-labelledby="notify-title">
            <h2 id="notify-title" className="text-[15px] font-semibold">
              Уведомления
            </h2>
            <Switch id="notify-failure" checked={draft.notifyOnFailure} onChange={(value) => setDraft({ ...draft, notifyOnFailure: value })} label="Уведомлять об откатах" description="Системное уведомление, когда итерация откатилась" />
            <Switch id="notify-stop" checked={draft.notifyOnStop} onChange={(value) => setDraft({ ...draft, notifyOnStop: value })} label="Уведомлять об остановке цикла" description="В том числе после неудач подряд и падения" />
            <Switch
              id="notify-report"
              checked={draft.notifyRunReport}
              onChange={(value) => setDraft({ ...draft, notifyRunReport: value })}
              label="Отчёт в конце запуска"
              description="Короткая сводка в уведомлении: итерации, откаты, расход. Без модели и без токенов"
            />
          </section>
          <DigestSection draft={draft} setDraft={setDraft} />
          <button
            type="button"
            onClick={() => void navigate({ search: { mode: 'advanced' } })}
            className="flex items-center justify-between rounded-lg border border-line bg-raised px-5 py-4 text-left transition-colors hover:border-line-strong"
          >
            <span>
              <span className="block text-[14px] font-semibold">Расширенные настройки</span>
              <span className="block text-[12.5px] text-text-3">Окружение и PATH, строка меню, мини-окно, данные приложения, командная строка</span>
            </span>
            <ArrowRight className="size-4 text-text-3" aria-hidden />
          </button>
            </>
          )}
          {save.error ? <Banner tone="fail" title="Не сохранилось">{errorText(save.error)}</Banner> : null}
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

function DigestSection({ draft, setDraft }: { draft: AppSettings; setDraft: (settings: AppSettings) => void }) {
  const client = useQueryClient();
  const [token, setToken] = useState('');
  const saveToken = useMutation({
    mutationFn: (value: string | null) => call('app.setTelegramToken', { token: value }),
    onSuccess: async () => {
      setToken('');
      await client.invalidateQueries({ queryKey: keys.settings });
    },
  });
  const sendNow = useMutation({ mutationFn: () => call('app.sendDigestNow', null) });
  const digest = draft.digest;
  const set = (patch: Partial<AppSettings['digest']>): void => setDraft({ ...draft, digest: { ...digest, ...patch } });
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-5" aria-labelledby="digest-title">
      <h2 id="digest-title" className="text-[15px] font-semibold">
        Ежедневная сводка
      </h2>
      <Switch
        id="digest-enabled"
        checked={digest.enabled}
        onChange={(value) => set({ enabled: value })}
        label="Присылать сводку за сутки"
        description="По всем проектам, где были итерации. Если компьютер спал, уйдёт при первой возможности после времени"
      />
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[13px] text-text-2">
          в
          <Input type="time" className="w-28 font-mono" value={digest.time} onChange={(event) => set({ time: event.target.value })} />
        </label>
        <label className="flex items-center gap-2 text-[13px] text-text-2">
          <input type="checkbox" className="size-4 accent-[var(--ink)]" checked={digest.withSummary} onChange={(event) => set({ withSummary: event.target.checked })} />
          с пересказом модели (центы за проект)
        </label>
      </div>
      <Field label="Telegram: id чата" htmlFor="digest-chat" hint="Напиши боту /start, id чата подскажет @userinfobot">
        <Input id="digest-chat" className="font-mono text-[13px]" value={digest.telegramChatId ?? ''} onChange={(event) => set({ telegramChatId: event.target.value.trim() || null })} />
      </Field>
      <Field
        label="Telegram: токен бота"
        htmlFor="digest-token"
        hint={draft.telegramTokenSet ? 'Токен сохранён в системном хранилище секретов' : 'Токен от @BotFather; хранится зашифрованным системой'}
        error={saveToken.error ? errorText(saveToken.error) : null}
      >
        <div className="flex gap-2">
          <Input id="digest-token" type="password" autoComplete="off" className="font-mono text-[13px]" placeholder={draft.telegramTokenSet ? '••••••••' : ''} value={token} onChange={(event) => setToken(event.target.value)} />
          <Button disabled={!token.trim()} busy={saveToken.isPending} onClick={() => saveToken.mutate(token)}>
            Сохранить
          </Button>
          {draft.telegramTokenSet ? (
            <Button variant="ghost" busy={saveToken.isPending} onClick={() => saveToken.mutate(null)}>
              Удалить
            </Button>
          ) : null}
        </div>
      </Field>
      <Field label="Вебхук" htmlFor="digest-webhook" hint="https адрес: сводка уйдёт JSON-ом с полями text и content (Slack, Discord, свой сервер)">
        <Input id="digest-webhook" className="font-mono text-[13px]" placeholder="https://" value={digest.webhookUrl ?? ''} onChange={(event) => set({ webhookUrl: event.target.value.trim() || null })} />
      </Field>
      <div className="flex items-center gap-3">
        <Button busy={sendNow.isPending} onClick={() => sendNow.mutate()}>
          Отправить сейчас
        </Button>
        {sendNow.isSuccess ? <span className="text-[13px] text-ok">Отправлено в каналов: {sendNow.data.sent}</span> : null}
        {sendNow.error ? <span className="text-[13px] text-fail">{errorText(sendNow.error)}</span> : null}
      </div>
      <p className="text-[12.5px] text-text-3">Отправка сейчас берёт сохранённые настройки: сначала сохрани изменения.</p>
    </section>
  );
}
