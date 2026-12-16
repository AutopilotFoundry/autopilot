import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, ExternalLink, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import type { AppSettings, TelegramIterationEvents, TelegramLink } from '@shared/api';

import { call, errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { keys, useSettings } from '../lib/queries';

import { Button, Field, Input, Kbd, Select, Switch } from './ui';

const LINK_POLL_MS = 2_000;

const COMMANDS = [
  'status',
  'run',
  'stop',
  'skip',
  'plan',
  'backlog',
  'task',
  'note',
  'steer',
  'log',
  'report',
  'notify',
] as const;

const ITERATION_EVENTS: TelegramIterationEvents[] = ['all', 'failures', 'off'];

function Step({
  done,
  index,
  title,
  children,
}: {
  done: boolean;
  index: number;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      {done ? (
        <CheckCircle2
          className="mt-0.5 size-4.5 shrink-0 text-ok"
          aria-label={t('settings:telegram.done')}
        />
      ) : (
        <Circle
          className="mt-0.5 size-4.5 shrink-0 text-text-3"
          aria-label={t('settings:telegram.step', { index })}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">
        <p className="text-[13.5px] font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
}

// Telegram: три шага подключения, что присылать и шпаргалка по командам. Токен и привязанный чат берутся из
// сохранённых настроек (их меняют отдельные вызовы), остальное — из черновика формы
export function TelegramSection({
  draft,
  setDraft,
}: {
  draft: AppSettings;
  setDraft: (settings: AppSettings) => void;
}) {
  const client = useQueryClient();
  const saved = useSettings().data ?? draft;
  const [token, setToken] = useState('');
  const [link, setLink] = useState<TelegramLink | null>(null);
  const linked = saved.telegram.chatId !== null;
  const refresh = (): Promise<void> => client.invalidateQueries({ queryKey: keys.settings });
  const saveToken = useMutation({
    mutationFn: (value: string | null) => call('app.setTelegramToken', { token: value }),
    onSuccess: async () => {
      setToken('');
      setLink(null);
      await refresh();
    },
  });
  const createLink = useMutation({
    mutationFn: () => call('app.telegramLink', null),
    onSuccess: setLink,
  });
  const unlink = useMutation({
    mutationFn: () => call('app.telegramUnlink', null),
    onSuccess: refresh,
  });

  // Пока код привязки жив, окно ждёт, когда человек нажмёт «Start» в Telegram
  useEffect(() => {
    if (!link || linked) return;
    const timer = setInterval(() => {
      if (Date.parse(link.expiresAt) < Date.now()) setLink(null);
      else void client.invalidateQueries({ queryKey: keys.settings });
    }, LINK_POLL_MS);
    return () => clearInterval(timer);
  }, [client, link, linked]);
  useEffect(() => {
    if (linked) setLink(null);
  }, [linked]);

  const telegram = draft.telegram;
  const setTelegram = (patch: Partial<AppSettings['telegram']>): void =>
    setDraft({ ...draft, telegram: { ...telegram, ...patch } });
  const setEvents = (patch: Partial<AppSettings['telegram']['events']>): void =>
    setTelegram({ events: { ...telegram.events, ...patch } });

  return (
    <section
      className="flex flex-col gap-5 rounded-lg border border-line bg-raised p-5"
      aria-labelledby="telegram-title">
      <div className="flex items-start gap-3">
        <Send className="mt-0.5 size-5 text-ink" aria-hidden />
        <div>
          <h2 id="telegram-title" className="text-[15px] font-semibold">
            Telegram
          </h2>
          <p className="mt-0.5 max-w-[64ch] text-[13px] leading-relaxed text-text-2">
            {t('settings:telegram.about')}
          </p>
        </div>
      </div>

      <ol className="flex flex-col gap-5">
        <Step index={1} done={saved.telegramTokenSet} title={t('settings:telegram.step1')}>
          <p className="text-[13px] leading-relaxed text-text-2">
            <Trans
              t={t}
              i18nKey="settings:telegram.step1About"
              components={{
                bf: (
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-ink hover:underline"
                  />
                ),
                k: <Kbd>{null}</Kbd>,
                token: <span className="font-mono text-[12px]" />,
              }}
            />
          </p>
          <Field
            label={t('settings:telegram.token')}
            htmlFor="telegram-token"
            hint={
              saved.telegramTokenSet
                ? t('settings:telegram.tokenSaved')
                : t('settings:telegram.tokenNote')
            }
            error={saveToken.error ? errorText(saveToken.error) : null}>
            <div className="flex gap-2">
              <Input
                id="telegram-token"
                type="password"
                autoComplete="off"
                className="font-mono text-[13px]"
                placeholder={saved.telegramTokenSet ? '••••••••' : ''}
                value={token}
                onChange={event => setToken(event.target.value)}
              />
              <Button
                disabled={!token.trim()}
                busy={saveToken.isPending}
                onClick={() => saveToken.mutate(token)}>
                {t('settings:telegram.save')}
              </Button>
              {saved.telegramTokenSet ? (
                <Button
                  variant="ghost"
                  busy={saveToken.isPending}
                  onClick={() => saveToken.mutate(null)}>
                  {t('settings:telegram.delete')}
                </Button>
              ) : null}
            </div>
          </Field>
        </Step>

        <Step index={2} done={linked} title={t('settings:telegram.step2')}>
          {linked ? (
            <div className="flex flex-wrap items-center gap-3 text-[13px] text-text-2">
              <Trans
                t={t}
                i18nKey="settings:telegram.linked"
                components={{ k: <Kbd>{null}</Kbd> }}
              />
              <Button
                size="sm"
                variant="ghost"
                busy={unlink.isPending}
                onClick={() => unlink.mutate()}>
                {t('settings:telegram.unlink')}
              </Button>
            </div>
          ) : link ? (
            <div className="flex flex-col gap-2 rounded-md border border-ink/30 bg-ink-soft/40 p-3 text-[13px] text-text-2">
              <p>
                <Trans
                  t={t}
                  i18nKey="settings:telegram.openBot"
                  values={{ bot: link.botName }}
                  components={{ b: <span className="font-medium text-text" /> }}
                />
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-2 rounded-md bg-ink px-3 font-medium text-ink-text hover:brightness-110">
                  <ExternalLink className="size-4" aria-hidden />
                  {t('settings:telegram.openTelegram')}
                </a>
                <span className="text-[12.5px] text-text-3">
                  <Trans
                    t={t}
                    i18nKey="settings:telegram.orSend"
                    values={{ code: link.code }}
                    components={{ code: <span className="font-mono text-text-2" /> }}
                  />
                </span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Button
                className="self-start"
                disabled={!saved.telegramTokenSet}
                busy={createLink.isPending}
                onClick={() => createLink.mutate()}>
                {t('settings:telegram.link')}
              </Button>
              {createLink.error ? (
                <p className="text-[12.5px] text-fail">{errorText(createLink.error)}</p>
              ) : null}
              {!saved.telegramTokenSet ? (
                <p className="text-[12.5px] text-text-3">{t('settings:telegram.tokenFirst')}</p>
              ) : null}
            </div>
          )}
        </Step>

        <Step index={3} done={linked} title={t('settings:telegram.step3')}>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
            <Field
              label={t('settings:telegram.results')}
              htmlFor="telegram-iterations"
              hint={t('settings:telegram.resultsHint')}>
              <Select
                id="telegram-iterations"
                value={telegram.events.iterations}
                onChange={event => {
                  const value = ITERATION_EVENTS.find(option => option === event.target.value);
                  if (value) setEvents({ iterations: value });
                }}>
                {ITERATION_EVENTS.map(option => (
                  <option key={option} value={option}>
                    {t(`settings:telegram.iterations.${option}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Switch
            id="telegram-stops"
            checked={telegram.events.stops}
            onChange={value => setEvents({ stops: value })}
            label={t('settings:telegram.stops')}
            description={t('settings:telegram.stopsAbout')}
          />
          <Switch
            id="telegram-limits"
            checked={telegram.events.limits}
            onChange={value => setEvents({ limits: value })}
            label={t('settings:telegram.limits')}
            description={t('settings:telegram.limitsAbout')}
          />
          <Switch
            id="telegram-control"
            checked={telegram.control}
            onChange={value => setTelegram({ control: value })}
            label={t('settings:telegram.control')}
            description={t('settings:telegram.controlAbout')}
          />
          <p className="text-[12.5px] text-text-3">{t('settings:telegram.sameInChat')}</p>
        </Step>
      </ol>

      <details className="group rounded-md border border-line bg-sunken/40 px-4 py-3 text-[13px]">
        <summary className="cursor-pointer font-medium text-text select-none">
          {t('settings:telegram.howTo')}
        </summary>
        <div className="mt-3 flex flex-col gap-3 leading-relaxed text-text-2">
          <p>
            <Trans
              t={t}
              i18nKey="settings:telegram.howButtons"
              components={{ b: <span className="font-medium text-text" /> }}
            />
          </p>
          <p>
            <Trans
              t={t}
              i18nKey="settings:telegram.howText"
              components={{ b: <span className="font-medium text-text" /> }}
            />
          </p>
          <ul className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            {COMMANDS.map(item => (
              <li key={item} className="contents">
                <span className="font-mono text-[12.5px] text-text">/{item}</span>
                <span>{t(`settings:telegram.commands.${item}`)}</span>
              </li>
            ))}
          </ul>
          <p>
            <Trans
              t={t}
              i18nKey="settings:telegram.howProject"
              components={{ code: <span className="font-mono text-[12.5px]" /> }}
            />
          </p>
        </div>
      </details>
    </section>
  );
}
