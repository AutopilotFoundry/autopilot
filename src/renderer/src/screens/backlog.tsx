import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  ClipboardList,
  GripVertical,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { attachmentRef } from '@shared/loop';
import type {
  BacklogItemRecord,
  SubtaskRecord,
  TaskDraft,
  TaskPlace,
  TaskStatus,
} from '@shared/tasks';

import {
  AttachBar,
  AttachDropZone,
  AttachmentChip,
  attachmentLines,
  attachmentsIn,
  stripAttachments,
  useAttachments,
} from '../components/attachments';
import { ConfirmDialog } from '../components/confirm';
import { LoadMore, useRevealed } from '../components/infinite-list';
import { Pagination } from '../components/pagination';
import { Banner, Button, IconButton, Input, Textarea } from '../components/ui';
import { errorText } from '../lib/api';
import { keys, useAction, useBacklog, useBacklogHistory, useProject } from '../lib/queries';

type Tab = 'open' | 'done' | 'blocked';

const TABS: { value: Tab; label: string }[] = [
  { value: 'open', label: 'Открытые' },
  { value: 'done', label: 'Сделанные' },
  { value: 'blocked', label: 'Заблокированные' },
];

// Перетаскивание задачи: в данных — только её id
const DRAG_TYPE = 'application/x-backlog-item';
const PAGE_SIZE = 25;
const STATUS_MARK: Record<TaskStatus, string> = { open: '·', done: '✓', blocked: '✗' };

export function BacklogScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  // Задача из ссылки «Хода»: открытая показывается окном поверх списка
  const { item } = useSearch({ from: '/_app/projects/$projectId/backlog' });
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('open');
  return (
    <div className="mx-auto flex max-w-[980px] flex-col gap-5 px-8 py-6">
      <div className="flex items-center justify-between gap-4">
        <p className="max-w-[62ch] text-[13.5px] leading-relaxed text-text-2">
          Порядок — это приоритет: цикл берёт первую открытую задачу и делает её подзадачи по одной
          за итерацию. Когда все подзадачи закрыты, задачу принимает приёмка или она считается
          сделанной.
        </p>
        <div
          className="flex shrink-0 rounded-md border border-line bg-raised p-0.5"
          role="tablist"
          aria-label="Задачи">
          {TABS.map(entry => (
            <button
              key={entry.value}
              type="button"
              role="tab"
              aria-selected={tab === entry.value}
              onClick={() => setTab(entry.value)}
              className="rounded px-2.5 py-1 text-[12.5px] text-text-2 aria-selected:bg-sunken aria-selected:font-medium aria-selected:text-text">
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'open' ? (
        <OpenTasks
          projectId={projectId}
          openId={item ?? null}
          onOpen={itemId =>
            void navigate({
              to: '/projects/$projectId/backlog',
              params: { projectId },
              search: itemId === null ? {} : { item: itemId },
              replace: true,
            })
          }
        />
      ) : (
        <History key={tab} projectId={projectId} status={tab} />
      )}
    </div>
  );
}

function OpenTasks({
  projectId,
  openId,
  onOpen,
}: {
  projectId: string;
  openId: string | null;
  onOpen: (itemId: string | null) => void;
}) {
  const backlog = useBacklog(projectId);
  const project = useProject(projectId);
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const add = useAction('backlog.add', invalidate);
  const move = useAction('backlog.move', invalidate);
  const [adding, setAdding] = useState(false);
  const [pasting, setPasting] = useState(false);
  const items = backlog.data ?? [];
  // Задача в окне берётся из живого списка: правки агента и цикла видны сразу; ушедшая из открытых закрывает окно
  const opened = items.find(item => item.id === openId) ?? null;
  const revealed = useRevealed(items, projectId);
  const tags = (project.data?.config?.tagRules ?? []).map(rule => rule.tag);
  const error = add.error ?? move.error;
  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <Banner tone="fail" title="Бэклог не изменён">
          {errorText(error)}
        </Banner>
      ) : null}
      {adding ? (
        <TaskForm
          projectId={projectId}
          tags={tags}
          busy={add.isPending}
          onCancel={() => setAdding(false)}
          onSubmit={(draft, place) =>
            add.mutate({ projectId, tasks: [draft], place }, { onSuccess: () => setAdding(false) })
          }
        />
      ) : pasting ? (
        <PasteForm projectId={projectId} onDone={() => setPasting(false)} />
      ) : (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong py-3 text-[13.5px] text-text-2 transition-colors hover:border-ink hover:bg-ink-soft hover:text-ink">
            <Plus className="size-4" aria-hidden />
            Добавить задачу
          </button>
          <Button icon={ClipboardList} className="h-auto" onClick={() => setPasting(true)}>
            Вставить списком
          </Button>
        </div>
      )}
      {backlog.isSuccess && items.length === 0 ? (
        <p className="rounded-lg border border-line bg-raised px-5 py-8 text-center text-[13.5px] leading-relaxed text-text-2">
          Задач нет. Когда цикл найдёт пустой бэклог, он сам проанализирует проект и заведёт задачи
          — если задачи в этом проекте ставит не только человек.
        </p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {revealed.visible.map((item, index) => (
          <ItemRow
            key={item.id}
            item={item}
            index={index}
            last={index === items.length - 1}
            busy={move.isPending}
            onOpen={() => onOpen(item.id)}
            onMove={target => move.mutate({ itemId: item.id, index: target })}
            onDrop={dragged => {
              if (dragged !== item.id) move.mutate({ itemId: dragged, index });
            }}
          />
        ))}
      </ol>
      <LoadMore hasMore={revealed.hasMore} onMore={revealed.more} />
      {opened ? (
        <TaskDialog
          key={opened.id}
          projectId={projectId}
          item={opened}
          current={items[0]?.id === opened.id}
          tags={tags}
          onClose={() => onOpen(null)}
        />
      ) : null}
    </div>
  );
}

// Строка задачи в списке: коротко, по щелчку задача открывается в окне. Порядок — перетаскиванием или стрелками
function ItemRow({
  item,
  index,
  last,
  busy,
  onOpen,
  onMove,
  onDrop,
}: {
  item: BacklogItemRecord;
  index: number;
  last: boolean;
  busy: boolean;
  onOpen: () => void;
  onMove: (index: number) => void;
  onDrop: (draggedId: string) => void;
}) {
  const [dropTarget, setDropTarget] = useState(false);
  return (
    <li
      draggable={!busy}
      onDragStart={event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData(DRAG_TYPE, item.id);
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
        event.preventDefault();
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={event => {
        event.preventDefault();
        setDropTarget(false);
        const dragged = event.dataTransfer.getData(DRAG_TYPE);
        if (dragged) onDrop(dragged);
      }}
      className={`group rounded-lg border bg-raised shadow-card transition-colors hover:border-line-strong ${index === 0 ? 'border-ink/50 ring-1 ring-ink/20' : 'border-line'} ${dropTarget ? 'border-t-2 border-t-ink' : ''}`}>
      <div className="flex items-start gap-3 px-4 py-3">
        <GripVertical
          className="mt-0.5 size-4 shrink-0 cursor-grab text-text-3 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing"
          aria-hidden
        />
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <ItemBadges item={item} current={index === 0} />
          <span className="mt-1 block text-[13.5px] leading-relaxed">{item.title}</span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
          <IconButton
            icon={ArrowUp}
            label="Выше"
            disabled={index === 0 || busy}
            onClick={() => onMove(index - 1)}
          />
          <IconButton
            icon={ArrowDown}
            label="Ниже"
            disabled={last || busy}
            onClick={() => onMove(index + 1)}
          />
        </div>
      </div>
    </li>
  );
}

function ItemBadges({ item, current }: { item: BacklogItemRecord; current: boolean }) {
  const done = item.subtasks.filter(subtask => subtask.status === 'done').length;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {current ? <Badge tone="ink">в работе</Badge> : null}
      {item.subtasks.length > 0 ? (
        <Badge tone="plain">
          подзадач {done}/{item.subtasks.length}
        </Badge>
      ) : null}
      {item.requirements.length > 0 ? (
        <Badge tone="plain">требований {item.requirements.length}</Badge>
      ) : null}
      {item.reviewReturns + item.pmReturns > 0 ? (
        <Badge tone="warn">
          возвратов: техревью {item.reviewReturns}, ПМ {item.pmReturns}
        </Badge>
      ) : null}
      {item.branch ? <Badge tone="plain">{item.branch}</Badge> : null}
      {item.tags.map(tag => (
        <span
          key={tag}
          className="rounded border border-line bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-text-2">
          {tag}
        </span>
      ))}
    </span>
  );
}

// Задача в окне: текст и метки правятся на месте, ниже — требования и подзадачи, внизу — действия. Несохранённые
// правки (текст задачи или новая подзадача) не теряются молча: закрытие спрашивает подтверждение
function TaskDialog({
  projectId,
  item,
  current,
  tags,
  onClose,
}: {
  projectId: string;
  item: BacklogItemRecord;
  current: boolean;
  tags: string[];
  onClose: () => void;
}) {
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const update = useAction('backlog.update', invalidate);
  const remove = useAction('backlog.remove', invalidate);
  const block = useAction('backlog.block', invalidate);
  const resetSpec = useAction('backlog.resetSpec', invalidate);
  const addSubtasks = useAction('backlog.addSubtasks', invalidate);
  const [formDirty, setFormDirty] = useState(false);
  const [subtaskDirty, setSubtaskDirty] = useState(false);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // Сохранённый текст перерисовывает форму с новыми исходными значениями
  const [formKey, setFormKey] = useState(0);
  const dirty = formDirty || (addingSubtask && subtaskDirty);
  const pending = update.isPending || remove.isPending || block.isPending || resetSpec.isPending;
  const error = update.error ?? remove.error ?? block.error ?? resetSpec.error ?? addSubtasks.error;
  const requestClose = (): void => {
    if (dirty) setConfirmClose(true);
    else onClose();
  };
  return (
    <Dialog.Root open onOpenChange={open => (open ? undefined : requestClose())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-[fade_150ms_ease-out]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-40 flex max-h-[calc(100vh-48px)] w-[min(760px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line bg-raised shadow-pop focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <ItemBadges item={item} current={current} />
              <Dialog.Title className="mt-1.5 text-[16px] leading-snug font-semibold">
                {item.title}
              </Dialog.Title>
            </div>
            <IconButton icon={X} label="Закрыть" onClick={requestClose} />
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
            <TaskForm
              key={formKey}
              projectId={projectId}
              initial={item}
              tags={tags}
              busy={update.isPending}
              embedded
              onDirtyChange={setFormDirty}
              onCancel={() => setFormKey(value => value + 1)}
              onSubmit={draft =>
                update.mutate(
                  { itemId: item.id, ...draft },
                  { onSuccess: () => setFormKey(value => value + 1) },
                )
              }
            />
            <ItemDetails
              projectId={projectId}
              item={item}
              onAddSubtask={() => setAddingSubtask(true)}
            />
            {addingSubtask ? (
              <TaskForm
                projectId={projectId}
                tags={tags}
                busy={addSubtasks.isPending}
                subtask
                onDirtyChange={setSubtaskDirty}
                onCancel={() => setAddingSubtask(false)}
                onSubmit={draft =>
                  addSubtasks.mutate(
                    { itemId: item.id, tasks: [draft] },
                    { onSuccess: () => setAddingSubtask(false) },
                  )
                }
              />
            ) : null}
            {error ? <p className="text-[12.5px] text-fail">{errorText(error)}</p> : null}
          </div>
          <div className="flex flex-wrap justify-between gap-2 border-t border-line px-5 py-3">
            <div className="flex flex-wrap gap-2">
              {item.specced ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Undo2}
                  disabled={pending}
                  onClick={() => resetSpec.mutate({ itemId: item.id })}>
                  Сбросить требования
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                icon={Ban}
                disabled={pending}
                onClick={() =>
                  block.mutate({ itemId: item.id, reason: 'заблокировано человеком' })
                }>
                Заблокировать
              </Button>
            </div>
            <Button
              size="sm"
              variant="danger"
              icon={Trash2}
              disabled={pending}
              onClick={() => remove.mutate({ itemId: item.id })}>
              Удалить задачу
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Закрыть без сохранения?"
        confirmLabel="Закрыть"
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}>
        Изменения в задаче не сохранены и пропадут.
      </ConfirmDialog>
    </Dialog.Root>
  );
}

function ItemDetails({
  projectId,
  item,
  onAddSubtask,
}: {
  projectId: string;
  item: BacklogItemRecord;
  onAddSubtask: () => void;
}) {
  const body = stripAttachments(item.body);
  const files = attachmentsIn(item.body);
  return (
    <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-text-2">
      {body ? <p className="whitespace-pre-wrap">{body}</p> : null}
      {files.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {files.map(file => (
            <AttachmentChip
              key={file.file}
              projectId={projectId}
              file={file.file}
              name={file.name}
            />
          ))}
        </div>
      ) : null}
      {item.goal ? (
        <p>
          <span className="font-medium text-text">Зачем: </span>
          {item.goal}
        </p>
      ) : null}
      {item.requirements.length > 0 ? (
        <div>
          <p className="font-medium text-text">Требования продакт-менеджера</p>
          <ol className="mt-1 flex flex-col gap-0.5">
            {item.requirements.map(requirement => (
              <li key={requirement.id}>
                <span className="font-mono text-text-3">{requirement.id}</span> {requirement.text}
              </li>
            ))}
          </ol>
          {item.outOfScope.length > 0 ? (
            <p className="mt-1 text-text-3">Не входит: {item.outOfScope.join('; ')}</p>
          ) : null}
        </div>
      ) : null}
      <div>
        <div className="flex items-center justify-between">
          <p className="font-medium text-text">Подзадачи</p>
          <Button size="sm" variant="ghost" icon={Plus} onClick={onAddSubtask}>
            Подзадача
          </Button>
        </div>
        {item.subtasks.length === 0 ? (
          <p className="text-text-3">
            Пока нет: их напишет продакт-менеджер, если он включён, или агент сделает задачу целиком
            и при необходимости разделит её сам.
          </p>
        ) : (
          <ol className="mt-1 flex flex-col gap-1">
            {item.subtasks.map(subtask => (
              <SubtaskRow key={subtask.id} projectId={projectId} subtask={subtask} />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function SubtaskRow({ projectId, subtask }: { projectId: string; subtask: SubtaskRecord }) {
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const status = useAction('backlog.subtaskStatus', invalidate);
  const remove = useAction('backlog.removeSubtask', invalidate);
  const busy = status.isPending || remove.isPending;
  const markTone =
    subtask.status === 'done'
      ? 'text-ok'
      : subtask.status === 'blocked'
        ? 'text-fail'
        : 'text-text-3';
  return (
    <li className="group/sub flex items-start gap-2 rounded px-1 py-0.5 hover:bg-sunken">
      <span className={`w-3 shrink-0 text-center ${markTone}`} aria-hidden>
        {STATUS_MARK[subtask.status]}
      </span>
      <div className="min-w-0 flex-1">
        <p className={subtask.status === 'done' ? 'text-text-3' : 'text-text'}>{subtask.title}</p>
        {subtask.note ? <p className="text-[12px] text-text-3">{subtask.note}</p> : null}
      </div>
      <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within/sub:opacity-100 group-hover/sub:opacity-100">
        {subtask.status === 'open' ? (
          <IconButton
            icon={Check}
            label="Отметить сделанной"
            disabled={busy}
            onClick={() => status.mutate({ subtaskId: subtask.id, status: 'done' })}
          />
        ) : (
          <IconButton
            icon={RotateCcw}
            label="Вернуть в работу"
            disabled={busy}
            onClick={() => status.mutate({ subtaskId: subtask.id, status: 'open' })}
          />
        )}
        <IconButton
          icon={Trash2}
          label="Удалить подзадачу"
          disabled={busy}
          className="hover:text-fail"
          onClick={() => remove.mutate({ subtaskId: subtask.id })}
        />
      </div>
    </li>
  );
}

function Badge({ tone, children }: { tone: 'ink' | 'plain' | 'warn'; children: ReactNode }) {
  const style =
    tone === 'ink'
      ? 'bg-ink font-semibold text-ink-text'
      : tone === 'warn'
        ? 'bg-warn-soft font-medium text-warn'
        : 'bg-sunken text-text-2';
  return <span className={`rounded-full px-2 py-0.5 text-[11px] ${style}`}>{children}</span>;
}

function History({ projectId, status }: { projectId: string; status: 'done' | 'blocked' }) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(PAGE_SIZE);
  const history = useBacklogHistory(projectId, status, page, size);
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const reopen = useAction('backlog.reopen', invalidate);
  const remove = useAction('backlog.remove', invalidate);
  const items = history.data?.items ?? [];
  const error = reopen.error ?? remove.error;
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <Banner tone="fail" title="Не изменено">
          {errorText(error)}
        </Banner>
      ) : null}
      {history.isSuccess && items.length === 0 ? (
        <p className="rounded-lg border border-line bg-raised px-5 py-8 text-center text-[13.5px] text-text-2">
          {status === 'done' ? 'Сделанных задач пока нет.' : 'Заблокированных задач нет.'}
        </p>
      ) : null}
      <ol className="flex flex-col gap-1.5">
        {items.map(item => (
          <li
            key={item.id}
            className="group flex items-start gap-3 rounded-lg border border-line bg-raised px-4 py-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px]">{item.title}</p>
              {item.note ? <p className="text-[12.5px] text-text-3">{item.note}</p> : null}
              <p className="text-[12px] text-text-3">
                {item.subtasks.length > 0
                  ? `подзадач ${item.subtasks.filter(entry => entry.status === 'done').length}/${item.subtasks.length}`
                  : ''}
                {item.subtasks.length > 0 && item.finishedAt ? ' · ' : ''}
                {item.finishedAt ? new Date(item.finishedAt).toLocaleString() : ''}
              </p>
            </div>
            <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
              <IconButton
                icon={RotateCcw}
                label="Вернуть в работу: в конец бэклога"
                disabled={reopen.isPending}
                onClick={() => reopen.mutate({ itemId: item.id })}
              />
              <IconButton
                icon={Trash2}
                label="Удалить из истории"
                disabled={remove.isPending}
                className="hover:text-fail"
                onClick={() => remove.mutate({ itemId: item.id })}
              />
            </div>
          </li>
        ))}
      </ol>
      <Pagination
        page={page}
        total={history.data?.total ?? 0}
        size={size}
        onPage={setPage}
        onSize={next => {
          setSize(next);
          setPage(0);
        }}
      />
    </div>
  );
}

// Вставка готового списка: строки «- [ ] Название», тело — строками с отступом
function PasteForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const importTasks = useAction('backlog.import', () => [keys.backlog(projectId)]);
  const [text, setText] = useState('');
  const submit = (place: TaskPlace): void =>
    importTasks.mutate({ projectId, markdown: text, place }, { onSuccess: onDone });
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-ink/40 bg-raised p-4 shadow-card">
      <Textarea
        autoFocus
        rows={8}
        value={text}
        onChange={event => setText(event.target.value)}
        aria-label="Задачи списком"
        placeholder={
          '- [ ] [ui] Название задачи\n  Подробности строками с отступом\n- [ ] Следующая задача'
        }
        className="font-mono text-[12.5px]"
      />
      {importTasks.error ? (
        <p className="text-[12.5px] text-fail">{errorText(importTasks.error)}</p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Отмена
        </Button>
        <Button busy={importTasks.isPending} disabled={!text.trim()} onClick={() => submit('top')}>
          В начало
        </Button>
        <Button
          variant="primary"
          busy={importTasks.isPending}
          disabled={!text.trim()}
          onClick={() => submit('bottom')}>
          В конец
        </Button>
      </div>
    </div>
  );
}

function TaskForm({
  projectId,
  initial,
  tags,
  busy,
  subtask = false,
  embedded = false,
  onDirtyChange,
  onCancel,
  onSubmit,
}: {
  projectId: string;
  initial?: Pick<BacklogItemRecord, 'title' | 'body' | 'tags'>;
  tags: string[];
  busy: boolean;
  subtask?: boolean;
  // Форма внутри окна задачи: без своей рамки, «Отмена» возвращает сохранённый текст
  embedded?: boolean;
  // Отличается ли форма от исходного: окно задачи спрашивает подтверждение перед закрытием
  onDirtyChange?: (dirty: boolean) => void;
  onCancel: () => void;
  onSubmit: (draft: TaskDraft, place: TaskPlace) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? '');
  // Вложения задачи живут в её тексте ссылками; в форме они отдельной полосой, текст — без них
  const [body, setBody] = useState(stripAttachments(initial?.body ?? ''));
  const attachments = useAttachments(
    projectId,
    attachmentsIn(initial?.body ?? '').map(item => ({ ...item, ref: attachmentRef(item.file) })),
  );
  const [selected, setSelected] = useState<string[]>(initial?.tags ?? []);
  const allTags = [...new Set([...tags, ...selected])];
  const valid = title.trim().length > 0 && !title.includes('\n') && !attachments.uploading;
  const initialFiles = attachmentsIn(initial?.body ?? '').map(file => file.file);
  const dirty =
    title !== (initial?.title ?? '') ||
    body !== stripAttachments(initial?.body ?? '') ||
    selected.join('\n') !== (initial?.tags ?? []).join('\n') ||
    attachments.items.map(file => file.file).join('\n') !== initialFiles.join('\n');
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const submit = (place: TaskPlace): void => {
    if (!valid) return;
    onSubmit(
      {
        title: title.trim(),
        body: [body.trim(), attachmentLines(attachments.items)].filter(Boolean).join('\n'),
        tags: selected,
      },
      place,
    );
  };
  return (
    <form
      className={
        embedded
          ? 'flex flex-col gap-3'
          : 'flex flex-col gap-3 rounded-lg border border-ink/40 bg-raised p-4 shadow-card'
      }
      onSubmit={event => {
        event.preventDefault();
        submit('bottom');
      }}>
      <Input
        autoFocus={!embedded}
        value={title}
        onChange={event => setTitle(event.target.value)}
        placeholder={
          subtask
            ? 'Подзадача: одно изменение на одну сессию агента'
            : 'Задача: возможность с проверяемым итогом'
        }
        aria-label={subtask ? 'Подзадача' : 'Задача'}
      />
      <AttachDropZone attachments={attachments}>
        <Textarea
          value={body}
          onChange={event => setBody(event.target.value)}
          rows={3}
          placeholder="Подробности, DoD, репозитории и файлы (необязательно). Скриншот — ⌘V или перетащи"
          aria-label="Подробности"
        />
      </AttachDropZone>
      <AttachBar projectId={projectId} attachments={attachments} />
      {allTags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Метки">
          <span className="mr-1 text-[12.5px] text-text-3">Метки</span>
          {allTags.map(tag => {
            const on = selected.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  setSelected(list => (on ? list.filter(item => item !== tag) : [...list, tag]))
                }
                className="rounded border border-line px-2 py-0.5 font-mono text-[12px] text-text-2 transition-colors aria-pressed:border-ink aria-pressed:bg-ink-soft aria-pressed:text-ink">
                {tag}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="flex justify-end gap-2">
        {embedded && !dirty ? null : (
          <Button variant="ghost" onClick={onCancel}>
            Отмена
          </Button>
        )}
        {embedded && !dirty ? null : initial || subtask ? (
          <Button variant="primary" type="submit" busy={busy} disabled={!valid}>
            {initial ? 'Сохранить' : 'Добавить'}
          </Button>
        ) : (
          <>
            <Button busy={busy} disabled={!valid} onClick={() => submit('top')}>
              В начало
            </Button>
            <Button variant="primary" type="submit" busy={busy} disabled={!valid}>
              В конец
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
