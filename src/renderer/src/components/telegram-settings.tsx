import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, ExternalLink, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import type { AppSettings, TelegramIterationEvents, TelegramLink } from '@shared/api';

import { call, errorText } from '../lib/api';
import { keys, useSettings } from '../lib/queries';

import { Button, Field, Input, Kbd, Select, Switch } from './ui';

const LINK_POLL_MS = 2_000;

const COMMANDS: { command: string; about: string }[] = [
  { command: '/status', about: 'проекты и что они делают, карточка с кнопками' },
  { command: '/run', about: 'запустить цикл' },
  { command: '/stop', about: 'остановить после текущей итерации' },
  { command: '/skip', about: 'прервать итерацию, цикл продолжится' },
  { command: '/plan', about: 'одна сессия планирования' },
  { command: '/backlog', about: 'бэклог: задачи, отметки, порядок' },
  { command: '/task', about: 'добавить задачу в бэклог' },
  { command: '/note', about: 'указание на следующую итерацию' },
  { command: '/steer', about: 'поправить агента прямо сейчас' },
  { command: '/log', about: 'последние строки журнала' },
  { command: '/report', about: 'отчёт за запуск, сутки или неделю' },
  { command: '/notify', about: 'какие события присылать' },
];

const ITERATION_EVENTS: { value: TelegramIterationEvents; label: string }[] = [
  { value: 'all', label: 'Каждая итерация' },
  { value: 'failures', label: 'Только откаты' },
  { value: 'off', label: 'Не присылать' },
];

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
        <CheckCircle2 className="mt-0.5 size-4.5 shrink-0 text-ok" aria-label="сделано" />
      ) : (
        <Circle className="mt-0.5 size-4.5 shrink-0 text-text-3" aria-label={`шаг ${index}`} />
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
            Итоги итераций и остановки приходят в чат, а циклом можно управлять с телефона:
            запускать, останавливать, давать указания агенту. Работает, пока приложение запущено на
            компьютере.
          </p>
        </div>
      </div>

      <ol className="flex flex-col gap-5">
        <Step index={1} done={saved.telegramTokenSet} title="Создай своего бота">
          <p className="text-[13px] leading-relaxed text-text-2">
            Открой{' '}
            <a
              href="https://t.me/BotFather"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-ink hover:underline">
              @BotFather
            </a>
            , отправь <Kbd>/newbot</Kbd>, придумай имя — он пришлёт токен вида{' '}
            <span className="font-mono text-[12px]">123456:ABC…</span>. Бот твой личный: команды
            исполняются только из чата, который ты подключишь.
          </p>
          <Field
            label="Токен бота"
            htmlFor="telegram-token"
            hint={
              saved.telegramTokenSet
                ? 'Сохранён в системном хранилище секретов'
                : 'Хранится зашифрованным системой'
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
                Сохранить
              </Button>
              {saved.telegramTokenSet ? (
                <Button
                  variant="ghost"
                  busy={saveToken.isPending}
                  onClick={() => saveToken.mutate(null)}>
                  Удалить
                </Button>
              ) : null}
            </div>
          </Field>
        </Step>

        <Step index={2} done={linked} title="Подключи чат">
          {linked ? (
            <div className="flex flex-wrap items-center gap-3 text-[13px] text-text-2">
              Чат подключён. Напиши боту <Kbd>/status</Kbd>, чтобы проверить.
              <Button
                size="sm"
                variant="ghost"
                busy={unlink.isPending}
                onClick={() => unlink.mutate()}>
                Отключить
              </Button>
            </div>
          ) : link ? (
            <div className="flex flex-col gap-2 rounded-md border border-ink/30 bg-ink-soft/40 p-3 text-[13px] text-text-2">
              <p>
                Открой бота <span className="font-medium text-text">@{link.botName}</span> и нажми
                «Запустить» (Start). Окно само заметит подключение.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-2 rounded-md bg-ink px-3 font-medium text-ink-text hover:brightness-110">
                  <ExternalLink className="size-4" aria-hidden />
                  Открыть Telegram
                </a>
                <span className="text-[12.5px] text-text-3">
                  или отправь боту <span className="font-mono text-text-2">/start {link.code}</span>{' '}
                  · код действует 10 минут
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
                Подключить чат
              </Button>
              {createLink.error ? (
                <p className="text-[12.5px] text-fail">{errorText(createLink.error)}</p>
              ) : null}
              {!saved.telegramTokenSet ? (
                <p className="text-[12.5px] text-text-3">Сначала сохрани токен бота</p>
              ) : null}
            </div>
          )}
        </Step>

        <Step index={3} done={linked} title="Выбери, что присылать">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
            <Field
              label="Итоги итераций"
              htmlFor="telegram-iterations"
              hint="Что сделано, коммиты, время, расход и причина отката">
              <Select
                id="telegram-iterations"
                value={telegram.events.iterations}
                onChange={event => {
                  const value = ITERATION_EVENTS.find(
                    option => option.value === event.target.value,
                  )?.value;
                  if (value) setEvents({ iterations: value });
                }}>
                {ITERATION_EVENTS.map(option => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Switch
            id="telegram-stops"
            checked={telegram.events.stops}
            onChange={value => setEvents({ stops: value })}
            label="Остановки цикла"
            description="Причина остановки и отчёт за запуск: что готово, что откатилось, ветки"
          />
          <Switch
            id="telegram-limits"
            checked={telegram.events.limits}
            onChange={value => setEvents({ limits: value })}
            label="Лимиты подписки"
            description="Какой агент упёрся в лимит и кто продолжил работу"
          />
          <Switch
            id="telegram-control"
            checked={telegram.control}
            onChange={value => setTelegram({ control: value })}
            label="Управление из чата"
            description="Выключи, чтобы бот только присылал события и не принимал команды"
          />
          <p className="text-[12.5px] text-text-3">
            То же самое меняется прямо в чате командой /notify. Ежедневная сводка настраивается
            ниже.
          </p>
        </Step>
      </ol>

      <details className="group rounded-md border border-line bg-sunken/40 px-4 py-3 text-[13px]">
        <summary className="cursor-pointer font-medium text-text select-none">
          Как управлять из Telegram
        </summary>
        <div className="mt-3 flex flex-col gap-3 leading-relaxed text-text-2">
          <p>
            Удобнее всего кнопками внизу чата:{' '}
            <span className="font-medium text-text">Проекты</span>,{' '}
            <span className="font-medium text-text">Бэклог</span> и{' '}
            <span className="font-medium text-text">Ещё</span>. Карточка проекта — пульт: запуск и
            остановка, бэклог, журнал, отчёт и действующие указания со снятием по кнопке. Бот держит
            одну панель и правит её на месте.
          </p>
          <p>
            <span className="font-medium text-text">Просто напиши текст</span> — бот спросит, что с
            ним сделать: поправить агента прямо сейчас (с текущими правками или откатив их),
            указание на следующую итерацию, постоянное правило, указание для планирования или задача
            в бэклог.
          </p>
          <ul className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            {COMMANDS.map(item => (
              <li key={item.command} className="contents">
                <span className="font-mono text-[12.5px] text-text">{item.command}</span>
                <span>{item.about}</span>
              </li>
            ))}
          </ul>
          <p>
            Проект в командах можно не указывать, если он один или уже открыт карточкой; иначе —
            первым словом: <span className="font-mono text-[12.5px]">/run royalis</span>.
          </p>
        </div>
      </details>
    </section>
  );
}
