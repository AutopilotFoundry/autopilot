import { useParams } from '@tanstack/react-router';
import {
  Check,
  CircleStop,
  ClipboardList,
  ListChecks,
  MessageSquarePlus,
  Send,
  Settings2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { parseBacklog } from '@shared/backlog';
import type { ChatMessage, ChatProposal, ChatState } from '@shared/chat';
import type { TaskPlace } from '@shared/tasks';

import {
  AttachBar,
  AttachDropZone,
  AttachmentChip,
  useAttachments,
} from '../components/attachments';
import { ChatHistory } from '../components/chat-history';
import { ConfirmDialog } from '../components/confirm';
import { MarkdownText } from '../components/markdown-text';
import { Banner, Button, Kbd, Textarea } from '../components/ui';
import { errorText } from '../lib/api';
import { keys, useAction, useBacklog, useChat } from '../lib/queries';

const NOTE_SCOPE_TEXT: Record<string, string> = {
  next: 'следующей итерации',
  always: 'всем итерациям, пока не отменишь',
  plan: 'сессии планирования',
};

// Обсуждение проекта: разговор с агентом о бэклоге, плане и настройках. Агент только читает; то, о чём договорились,
// он присылает предложением — новый бэклог, правку настроек или указание циклу, и оно применяется кнопкой
export function ChatScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const chat = useChat(projectId);
  const send = useAction('chat.send', () => [keys.chat(projectId)]);
  const stop = useAction('chat.stop');
  const reset = useAction('chat.reset', () => [keys.chat(projectId), keys.chatArchives(projectId)]);
  const [text, setText] = useState('');
  const attachments = useAttachments(projectId);
  const [confirmReset, setConfirmReset] = useState(false);
  const bottom = useRef<HTMLDivElement | null>(null);
  const state = chat.data;
  const count = state?.messages.length ?? 0;

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [count, state?.draft, state?.busy]);

  const [confirmCold, setConfirmCold] = useState(false);
  const ready = (text.trim().length > 0 || attachments.items.length > 0) && !attachments.uploading;
  const submit = (): void => {
    if (!ready || state?.busy) return;
    if (state && coldContext(state)) {
      setConfirmCold(true);
      return;
    }
    deliver();
  };
  const deliver = (): void => {
    send.mutate(
      { projectId, text, attachments: attachments.items.map(item => item.file) },
      {
        onSuccess: () => {
          setText('');
          attachments.clear();
        },
      },
    );
  };

  if (!state) return <div className="p-8 text-text-3">Загрузка…</div>;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto flex max-w-[860px] flex-col gap-5">
          {state.messages.length === 0 ? <Intro /> : null}
          {state.messages.map(message => (
            <Message key={message.id} projectId={projectId} message={message} />
          ))}
          {state.busy ? (
            <div className="flex flex-col gap-2 rounded-xl border border-line bg-raised px-5 py-4">
              {state.draft ? (
                <MarkdownText text={state.draft} className="text-[14px] text-text-2" />
              ) : null}
              <p className="animate-pulse font-mono text-[12px] text-text-3">
                {state.activity ? `читает: ${state.activity}` : 'думает…'}
              </p>
            </div>
          ) : null}
          <div ref={bottom} />
        </div>
      </div>
      <div className="shrink-0 border-t border-line bg-surface px-8 py-4">
        <div className="mx-auto flex max-w-[860px] flex-col gap-2">
          {send.error ? <p className="text-[12.5px] text-fail">{errorText(send.error)}</p> : null}
          <AttachDropZone attachments={attachments}>
            <Textarea
              rows={3}
              // Вкладка обсуждения открывается ради разговора: поле ввода сразу в фокусе
              autoFocus
              value={text}
              placeholder="Что строим дальше? Например: разбей задачу про оплату на части. Скриншот или файл — ⌘V или перетащи"
              onChange={event => setText(event.target.value)}
              onKeyDown={event => {
                // Shift+Enter (или ⌘Enter) отправляет, Enter переносит строку; ввод через IME не прерывается
                if (
                  event.key === 'Enter' &&
                  !event.nativeEvent.isComposing &&
                  (event.shiftKey || event.metaKey || event.ctrlKey)
                ) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
          </AttachDropZone>
          <AttachBar projectId={projectId} attachments={attachments} />
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12px] text-text-3">
              Агент читает код, файлы цикла и твои вложения, но ничего не меняет сам: бэклог,
              настройки и указания применяются кнопкой. <Kbd>Shift</Kbd> <Kbd>Enter</Kbd> —
              отправить
              {state.contextTokens !== null ? (
                <span
                  className={state.contextTokens >= 100_000 ? 'text-warn' : undefined}
                  title="Столько агент перечитывает на каждом сообщении этого разговора">
                  {' '}
                  · контекст ~{Math.round(state.contextTokens / 1000)} тыс.
                </span>
              ) : null}
            </p>
            <div className="flex shrink-0 gap-2">
              <ChatHistory projectId={projectId} disabled={state.busy} />
              <Button
                variant="ghost"
                icon={MessageSquarePlus}
                disabled={state.busy || state.messages.length === 0}
                onClick={() => setConfirmReset(true)}>
                Новый разговор
              </Button>
              {state.busy ? (
                <Button icon={CircleStop} onClick={() => stop.mutate({ projectId })}>
                  Остановить
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon={Send}
                  busy={send.isPending}
                  disabled={!ready}
                  onClick={submit}>
                  Отправить
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        open={confirmCold}
        onOpenChange={setConfirmCold}
        tone="primary"
        title="Разговор большой и давно молчит"
        confirmLabel="Всё равно отправить"
        busy={send.isPending}
        secondary={{
          label: 'Новый разговор',
          onClick: () => {
            setConfirmCold(false);
            reset.mutate({ projectId });
          },
        }}
        onConfirm={() => {
          setConfirmCold(false);
          deliver();
        }}>
        Контекст этого разговора — ~{Math.round((state.contextTokens ?? 0) / 1000)} тыс. токенов, а
        последний ответ был больше {COLD_MINUTES} минут назад: кэш сессии, скорее всего, истёк. Это
        сообщение заново загрузит весь контекст и обойдётся заметно дороже обычного. Если нужна
        только суть — дешевле начать новый разговор и пересказать её.
      </ConfirmDialog>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        tone="primary"
        title="Начать новый разговор?"
        confirmLabel="Начать заново"
        busy={reset.isPending}
        onConfirm={() => {
          setConfirmReset(false);
          reset.mutate({ projectId });
        }}>
        Текущий разговор уйдёт в архив — вернуться к нему можно через «Историю». Агент начнёт без
        его контекста.
      </ConfirmDialog>
    </div>
  );
}

// Предупреждать перед отправкой: контекст большой, а кэш сессии к этому времени, скорее всего, истёк
const COLD_CONTEXT = 50_000;
const COLD_MINUTES = 30;

function coldContext(state: ChatState): boolean {
  const last = state.messages.at(-1);
  if (state.contextTokens === null || state.contextTokens < COLD_CONTEXT || !last) return false;
  return Date.now() - new Date(last.at).getTime() > COLD_MINUTES * 60_000;
}

function Intro() {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-dashed border-line px-6 py-5 text-[13.5px] leading-relaxed text-text-2">
      <p className="font-medium text-text">Обсуди проект с агентом</p>
      <p>
        Он видит идею и цели, бэклог, сделанное и заблокированное, последние итерации и настройки, а
        код читает сам. Спроси, что делать дальше, попроси разбить или переставить задачи, поспорь о
        планке качества.
      </p>
      <p>
        Когда договоритесь, агент пришлёт предложение: новый бэклог, правку настроек или указание
        циклу. Ничего не меняется, пока ты не нажмёшь «Применить». Разговор можно вести и пока цикл
        работает: агент цикла не видит его до применения.
      </p>
    </div>
  );
}

function Message({ projectId, message }: { projectId: string; message: ChatMessage }) {
  if (message.role === 'user') {
    return (
      <div className="ml-auto flex max-w-[85%] flex-col gap-2 rounded-xl bg-ink-soft px-5 py-3 text-[14px]">
        <p className="whitespace-pre-wrap">{message.text}</p>
        {message.attachments.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {message.attachments.map(file => (
              <AttachmentChip key={file} projectId={projectId} file={file} />
            ))}
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {message.text ? <MarkdownText text={message.text} className="text-[14px]" /> : null}
      {message.error ? (
        <Banner tone="fail" title="Ответ не получен">
          {message.error}
        </Banner>
      ) : null}
      {message.proposals.map((proposal, index) => (
        <ProposalCard
          key={`${message.id}-${index}`}
          projectId={projectId}
          messageId={message.id}
          index={index}
          proposal={proposal}
        />
      ))}
      {message.agent ? (
        <p className="text-[11.5px] text-text-3">
          {message.agent}
          {message.costUsd !== null ? ` · $${message.costUsd.toFixed(2)}` : ''}
        </p>
      ) : null}
    </div>
  );
}

function ProposalCard({
  projectId,
  messageId,
  index,
  proposal,
}: {
  projectId: string;
  messageId: string;
  index: number;
  proposal: ChatProposal;
}) {
  const resolve = useAction('chat.resolve', () => [keys.chat(projectId)]);
  const [open, setOpen] = useState(false);
  const pending = proposal.status === 'pending';
  const title =
    proposal.kind === 'task'
      ? 'Задача с ТЗ'
      : proposal.kind === 'backlog'
        ? 'Новые задачи'
        : proposal.kind === 'config'
          ? 'Правка настроек'
          : `Указание ${NOTE_SCOPE_TEXT[proposal.scope] ?? ''}`;
  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border px-5 py-4 ${pending ? 'border-ink/50 bg-raised' : 'border-line opacity-75'}`}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[13.5px] font-semibold">
          {proposal.kind === 'config' ? (
            <Settings2 className="size-4" aria-hidden />
          ) : proposal.kind === 'task' ? (
            <ClipboardList className="size-4" aria-hidden />
          ) : (
            <ListChecks className="size-4" aria-hidden />
          )}
          {title}
        </p>
        <span className="text-[12px] text-text-3">
          {proposal.status === 'applied'
            ? 'применено'
            : proposal.status === 'dismissed'
              ? 'отклонено'
              : 'ждёт решения'}
        </span>
      </div>
      {proposal.kind === 'task' ? (
        <TaskSpec proposal={proposal} open={open} />
      ) : proposal.kind === 'backlog' ? (
        <BacklogDiff
          projectId={projectId}
          content={proposal.content}
          place={proposal.place}
          open={open}
        />
      ) : proposal.kind === 'config' ? (
        <ul className="flex flex-col gap-1 font-mono text-[12.5px] text-text-2">
          {proposal.changes.map(change => (
            <li key={change}>{change}</li>
          ))}
        </ul>
      ) : (
        <p className="text-[13.5px] whitespace-pre-wrap text-text-2">{proposal.text}</p>
      )}
      {resolve.error ? <p className="text-[12.5px] text-fail">{errorText(resolve.error)}</p> : null}
      {pending ? (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            icon={Check}
            busy={resolve.isPending}
            onClick={() => resolve.mutate({ projectId, messageId, index, action: 'apply' })}>
            Применить
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={X}
            disabled={resolve.isPending}
            onClick={() => resolve.mutate({ projectId, messageId, index, action: 'dismiss' })}>
            Отклонить
          </Button>
          {proposal.kind === 'backlog' || proposal.kind === 'task' ? (
            <button
              type="button"
              className="ml-auto text-[12.5px] text-ink hover:underline"
              onClick={() => setOpen(!open)}>
              {open ? 'Скрыть текст' : proposal.kind === 'task' ? 'Всё ТЗ' : 'Весь текст'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ТЗ задачи: название, цель и требования видны сразу, остальное — по кнопке «Всё ТЗ»
function TaskSpec({
  proposal,
  open,
}: {
  proposal: Extract<ChatProposal, { kind: 'task' }>;
  open: boolean;
}) {
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <div>
        <p className="font-medium">
          {proposal.task.tags.map(tag => `[${tag}] `).join('')}
          {proposal.task.title}
        </p>
        <p className="mt-1 text-text-2">{proposal.goal}</p>
        <p className="mt-1 text-[12px] text-text-3">
          {proposal.place === 'top' ? 'В начало' : 'В конец'} бэклога · требований{' '}
          {proposal.requirements.length} · подзадач {proposal.subtasks.length}
        </p>
      </div>
      <SpecList
        title="Требования"
        items={proposal.requirements.map((text, index) => `R${index + 1}. ${text}`)}
        limit={open ? null : 5}
      />
      {open ? (
        <>
          {proposal.task.body ? (
            <p className="whitespace-pre-wrap text-text-2">{proposal.task.body}</p>
          ) : null}
          <SpecList title="Не входит" items={proposal.outOfScope} limit={null} />
          <SpecList
            title="Подзадачи"
            items={proposal.subtasks.map(
              subtask => `${subtask.title}${subtask.body ? ` — ${subtask.body}` : ''}`,
            )}
            limit={null}
          />
        </>
      ) : null}
    </div>
  );
}

function SpecList({
  title,
  items,
  limit,
}: {
  title: string;
  items: string[];
  limit: number | null;
}) {
  if (items.length === 0) return null;
  const shown = limit === null ? items : items.slice(0, limit);
  return (
    <div>
      <p className="text-[12px] font-medium tracking-wide text-text-3 uppercase">{title}</p>
      <ul className="mt-1 flex flex-col gap-1 text-text-2">
        {shown.map(item => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      {shown.length < items.length ? (
        <p className="mt-1 text-[12px] text-text-3">и ещё {items.length - shown.length}</p>
      ) : null}
    </div>
  );
}

// Какие задачи предложение добавит: уже открытые с тем же названием пропускаются при применении
function BacklogDiff({
  projectId,
  content,
  place,
  open,
}: {
  projectId: string;
  content: string;
  place: TaskPlace;
  open: boolean;
}) {
  const current = useBacklog(projectId);
  const known = new Set((current.data ?? []).map(item => item.title));
  const proposed = parseBacklog(content).filter(task => task.mark === 'open');
  const added = proposed.filter(task => !known.has(task.title));
  return (
    <div className="flex flex-col gap-2 text-[13px]">
      <p className="text-text-2">
        Новых задач: {added.length}, {place === 'top' ? 'в начало' : 'в конец'} бэклога
        {proposed.length > added.length
          ? `; уже открыты и будут пропущены: ${proposed.length - added.length}`
          : ''}
      </p>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {proposed.map(task => (
          <li
            key={task.title}
            className={known.has(task.title) ? 'text-text-3 line-through' : 'text-ok'}>
            {task.tags.map(tag => `[${tag}] `).join('')}
            {task.title}
          </li>
        ))}
      </ol>
      {open ? (
        <pre className="max-h-[360px] overflow-auto rounded-lg bg-surface p-3 font-mono text-[12px] whitespace-pre-wrap">
          {content}
        </pre>
      ) : null}
    </div>
  );
}
