import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  ChevronRight,
  ClipboardList,
  GripVertical,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { Fragment, useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';

import { attachmentRef } from '@shared/loop';
import type {
  BacklogItemRecord,
  ItemHolder,
  SubtaskRecord,
  TaskDraft,
  TaskOrigin,
  TaskPlace,
  TaskStatus,
} from '@shared/tasks';
import { CHECK_TAG, itemSearchTexts, matchesQuery, NO_BROWSER_TAG, SOLO_TAG } from '@shared/tasks';

import {
  AttachBar,
  AttachDropZone,
  attachmentLines,
  attachmentsIn,
  stripAttachments,
  useAttachments,
} from '../components/attachments';
import { ConfirmDialog, useConfirm } from '../components/confirm';
import { HowItWorks } from '../components/how-it-works';
import { AwaitingChecks, CheckDecision } from '../components/human-check';
import { LoadMore, useRevealed } from '../components/infinite-list';
import { Pagination } from '../components/pagination';
import { SplitView, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import { Banner, Button, IconButton, Input, Select, Switch, Textarea } from '../components/ui';
import { errorText } from '../lib/api';
import { intlTag, t } from '../lib/i18n';
import {
  keys,
  useAction,
  useBacklog,
  useBacklogHistory,
  useBacklogHolders,
  useBacklogItem,
  useProject,
} from '../lib/queries';
import { useDebounced } from '../lib/use-debounced';
import { originLabel } from '../lib/vocabulary';

type Tab = 'open' | 'done' | 'blocked';

const TABS: Tab[] = ['open', 'done', 'blocked'];

// Перетаскивание задачи: в данных — только её id
const DRAG_TYPE = 'application/x-backlog-item';
const PAGE_SIZE = 25;
const COLUMNS_PANE: PaneOptions = { initial: 820, min: 420, max: 1200 };
const STATUS_MARK: Record<TaskStatus, string> = { open: '·', done: '✓', blocked: '✗' };
// Цвет подписи «кто поставил»: возвраты приёмки видны сразу
const ORIGIN_TONE: Record<TaskOrigin, string> = {
  human: 'bg-ink-soft text-ink',
  agent: 'bg-idle-soft text-text-2',
  pm: 'bg-plan-soft text-plan',
  review: 'bg-fail-soft text-fail',
  acceptance: 'bg-warn-soft text-warn',
  import: 'bg-idle-soft text-text-2',
};

export function BacklogScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  // Открытая задача — в адресе (?item=): окно открывается из списка, истории и по ссылке из «Хода»
  const { item: openId } = useSearch({ from: '/_app/projects/$projectId/backlog' });
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('open');
  const [query, setQuery] = useState('');
  const search = useDebounced(query.trim(), 250);
  const open = (itemId: string | null): void =>
    void navigate({
      to: '/projects/$projectId/backlog',
      params: { projectId },
      search: itemId === null ? {} : { item: itemId },
      replace: true,
    });
  return (
    <div className="mx-auto flex max-w-[980px] flex-col gap-5 px-8 py-6">
      <p className="max-w-[72ch] text-[13.5px] leading-relaxed text-text-2">{t('backlog:about')}</p>
      <div className="flex items-center gap-3">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-text-3"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('backlog:search')}
            aria-label={t('backlog:searchLabel')}
            className="pl-8"
          />
        </div>
        <div
          className="flex shrink-0 rounded-md border border-line bg-raised p-0.5"
          role="tablist"
          aria-label={t('backlog:list')}>
          {TABS.map(entry => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              onClick={() => setTab(entry)}
              className="cursor-pointer rounded px-2.5 py-1 text-[12.5px] text-text-2 aria-selected:bg-sunken aria-selected:font-medium aria-selected:text-text">
              {t(`backlog:tabs.${entry}`)}
            </button>
          ))}
        </div>
      </div>
      {tab === 'open' ? (
        <>
          <AwaitingChecks projectId={projectId} />
          <OpenTasks projectId={projectId} query={search} onOpen={open} />
        </>
      ) : (
        <History key={tab} projectId={projectId} status={tab} query={search} onOpen={open} />
      )}
      {openId ? (
        <OpenedTask key={openId} projectId={projectId} itemId={openId} onClose={() => open(null)} />
      ) : null}
    </div>
  );
}

// Окно задачи из адреса: задача читается целиком в любом статусе и обновляется вместе с бэклогом
function OpenedTask({
  projectId,
  itemId,
  onClose,
}: {
  projectId: string;
  itemId: string;
  onClose: () => void;
}) {
  const item = useBacklogItem(projectId, itemId);
  const project = useProject(projectId);
  const working = useWorking(projectId);
  if (!item.data) return null;
  const tags = (project.data?.config?.tagRules ?? []).map(rule => rule.tag);
  return (
    <TaskDialog
      projectId={projectId}
      item={item.data}
      current={working.has(itemId)}
      tags={tags}
      onClose={onClose}
    />
  );
}

// Задачи в работе: при параллельной работе — задачи слотов, иначе первая готовая (её предшественницы сделаны)
function useWorking(projectId: string): Set<string> {
  const project = useProject(projectId);
  const backlog = useBacklog(projectId);
  const holders = useBacklogHolders(projectId);
  const slots = project.data?.status.slots ?? [];
  if (slots.length > 0) return new Set(slots.flatMap(slot => (slot.itemId ? [slot.itemId] : [])));
  const first = (backlog.data ?? []).find(item => !holders.data?.[item.id]);
  return new Set(first ? [first.id] : []);
}

function OpenTasks({
  projectId,
  query,
  onOpen,
}: {
  projectId: string;
  query: string;
  onOpen: (itemId: string) => void;
}) {
  const backlog = useBacklog(projectId);
  const project = useProject(projectId);
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const add = useAction('backlog.add', invalidate);
  const move = useAction('backlog.move', invalidate);
  const [adding, setAdding] = useState(false);
  const [pasting, setPasting] = useState(false);
  const items = backlog.data ?? [];
  // При поиске порядок не меняется: номера и перестановка — по всему бэклогу
  const shown = query ? items.filter(item => matchesQuery(query, itemSearchTexts(item))) : items;
  const revealed = useRevealed(shown, projectId);
  const tags = (project.data?.config?.tagRules ?? []).map(rule => rule.tag);
  const holders = useBacklogHolders(projectId);
  const working = useWorking(projectId);
  const error = add.error ?? move.error;
  return (
    <div className="flex flex-col gap-3">
      {error ? (
        <Banner tone="fail" title={t('backlog:notChanged')}>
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
            {t('backlog:addTask')}
          </button>
          <Button icon={ClipboardList} className="h-auto" onClick={() => setPasting(true)}>
            {t('backlog:paste')}
          </Button>
        </div>
      )}
      {backlog.isSuccess && items.length === 0 ? (
        <p className="rounded-lg border border-line bg-raised px-5 py-8 text-center text-[13.5px] leading-relaxed text-text-2">
          {t('backlog:empty')}
        </p>
      ) : null}
      {query && backlog.isSuccess && items.length > 0 && shown.length === 0 ? (
        <p className="px-1 text-[13px] text-text-3">{t('backlog:noOpen')}</p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {revealed.visible.map(item => {
          const index = items.indexOf(item);
          return (
            <ItemRow
              key={item.id}
              item={item}
              index={index}
              last={index === items.length - 1}
              current={working.has(item.id)}
              holders={holders.data?.[item.id] ?? []}
              busy={move.isPending || query.length > 0}
              onOpen={() => onOpen(item.id)}
              onMove={target => move.mutate({ itemId: item.id, index: target })}
              onDrop={dragged => {
                if (dragged !== item.id) move.mutate({ itemId: dragged, index });
              }}
            />
          );
        })}
      </ol>
      <LoadMore hasMore={revealed.hasMore} onMore={revealed.more} />
    </div>
  );
}

// Строка задачи в списке: коротко, по щелчку задача открывается в окне. Порядок — перетаскиванием или стрелками
function ItemRow({
  item,
  index,
  last,
  current,
  holders,
  busy,
  onOpen,
  onMove,
  onDrop,
}: {
  item: BacklogItemRecord;
  index: number;
  last: boolean;
  current: boolean;
  holders: ItemHolder[];
  busy: boolean;
  onOpen: () => void;
  onMove: (index: number) => void;
  onDrop: (draggedId: string) => void;
}) {
  const [dropTarget, setDropTarget] = useState(false);
  // Первая строка описания без ссылок на вложения: по ней задачу узнают в списке, не открывая
  const preview = stripAttachments(item.body).trim().split('\n')[0] ?? '';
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
      onClick={onOpen}
      className={`group relative cursor-pointer overflow-hidden rounded-lg border bg-raised shadow-card transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-line-strong hover:shadow-pop ${current ? 'border-ink/50 ring-1 ring-ink/20' : 'border-line'} ${dropTarget ? 'border-t-2 border-t-ink' : ''}`}>
      {current ? <span className="absolute inset-y-0 left-0 w-1 bg-ink" aria-hidden /> : null}
      <div className="flex items-start gap-3 py-3 pr-3 pl-4">
        <span className="flex w-5 shrink-0 flex-col items-center pt-0.5">
          <span className="font-mono text-[12px] text-text-3 tabular group-hover:hidden">
            {index + 1}
          </span>
          <GripVertical
            className="hidden size-4 cursor-grab text-text-3 group-hover:block active:cursor-grabbing"
            aria-hidden
          />
        </span>
        <button
          type="button"
          onClick={event => {
            event.stopPropagation();
            onOpen();
          }}
          className="min-w-0 flex-1 cursor-pointer text-left">
          <span className="block text-[14px] leading-snug font-medium">{item.title}</span>
          {preview ? (
            <span className="mt-0.5 block truncate text-[12.5px] text-text-3">{preview}</span>
          ) : null}
          <span className="mt-2 block">
            <ItemBadges item={item} current={current} holders={holders} />
          </span>
          {item.subtasks.length > 0 ? (
            <span className="mt-2 block h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
              <span
                className="block h-full rounded-full bg-ok"
                style={{
                  width: `${Math.round((item.subtasks.filter(entry => entry.status === 'done').length / item.subtasks.length) * 100)}%`,
                }}
              />
            </span>
          ) : null}
        </button>
        <div
          className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
          onClick={event => event.stopPropagation()}>
          <IconButton
            icon={ArrowUp}
            label={t('backlog:up')}
            disabled={index === 0 || busy}
            onClick={() => onMove(index - 1)}
          />
          <IconButton
            icon={ArrowDown}
            label={t('backlog:down')}
            disabled={last || busy}
            onClick={() => onMove(index + 1)}
          />
        </div>
      </div>
    </li>
  );
}

function ItemBadges({
  item,
  current,
  holders = [],
}: {
  item: BacklogItemRecord;
  current: boolean;
  holders?: ItemHolder[];
}) {
  const done = item.subtasks.filter(subtask => subtask.status === 'done').length;
  const first = holders[0];
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {current ? <Badge tone="ink">{t('backlog:inWork')}</Badge> : null}
      {first ? (
        <Badge tone="warn">
          {holders.length > 1
            ? t('backlog:order.waitsMany', { title: first.title, count: holders.length - 1 })
            : t('backlog:order.waits', { title: first.title })}
        </Badge>
      ) : item.after.length > 0 && item.status === 'open' ? (
        <Badge tone="plain">{t('backlog:order.ready')}</Badge>
      ) : null}
      {item.merge === 'pending' ? (
        <Badge tone="plain">{t('backlog:order.mergePending')}</Badge>
      ) : null}
      {item.merge === 'failed' ? <Badge tone="warn">{t('backlog:order.mergeFailed')}</Badge> : null}
      {item.check === 'pending' ? <Badge tone="warn">{t('backlog:check.badge')}</Badge> : null}
      {item.check === 'accepted' ? <Badge tone="plain">{t('backlog:check.accepted')}</Badge> : null}
      {item.subtasks.length > 0 ? (
        <Badge tone="plain">
          {t('backlog:subtasksProgress', { done, total: item.subtasks.length })}
        </Badge>
      ) : null}
      {item.requirements.length > 0 ? (
        <Badge tone="plain">
          {t('backlog:requirementsCount', { count: item.requirements.length })}
        </Badge>
      ) : null}
      {item.reviewReturns + item.pmReturns > 0 ? (
        <Badge tone="warn">
          {t('backlog:returnsBadge', { review: item.reviewReturns, pm: item.pmReturns })}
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
  const reopen = useAction('backlog.reopen', invalidate);
  const restart = useAction('backlog.restart', invalidate);
  const holders = useBacklogHolders(projectId);
  const confirm = useConfirm();
  // Сделанная или заблокированная задача открывается для просмотра: правки — после «Вернуть в работу»
  const finished = item.status !== 'open';
  // Граница между подзадачами и описанием тянется мышью; ширина запоминается для всех задач
  const columns = usePane('backlog.task-dialog', COLUMNS_PANE);
  const [formDirty, setFormDirty] = useState(false);
  const [subtaskDirty, setSubtaskDirty] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  // Сохранённый текст перерисовывает форму с новыми исходными значениями
  const [formKey, setFormKey] = useState(0);
  const dirty = formDirty || subtaskDirty;
  const pending =
    update.isPending ||
    remove.isPending ||
    block.isPending ||
    resetSpec.isPending ||
    reopen.isPending ||
    restart.isPending;
  const error =
    update.error ?? remove.error ?? block.error ?? resetSpec.error ?? reopen.error ?? restart.error;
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
          className="fixed top-1/2 left-1/2 z-40 flex h-[calc(100vh-48px)] w-[min(1600px,calc(100vw-48px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line bg-raised shadow-pop focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className="min-w-0">
              <ItemBadges item={item} current={current} holders={holders.data?.[item.id] ?? []} />
              <Dialog.Title className="mt-2 text-[18px] leading-snug font-semibold">
                {item.title}
              </Dialog.Title>
            </div>
            <IconButton icon={X} label={t('backlog:close')} onClick={requestClose} />
          </div>
          {item.status === 'done' && item.check === 'pending' ? (
            <div className="border-b border-warn/30 bg-warn-soft/40 px-6 py-3">
              <CheckDecision projectId={projectId} item={item} />
            </div>
          ) : null}
          <div className="min-h-0 flex-1 overflow-y-auto bg-sunken px-6 py-5">
            <SplitView
              pane={columns}
              label={t('backlog:subtasksWidth')}
              restoreLabel={t('backlog:subtasks')}
              side={
                <div className="flex min-w-0 flex-col gap-4">
                  <SubtasksSection
                    projectId={projectId}
                    item={item}
                    readOnly={finished}
                    onDirtyChange={setSubtaskDirty}
                  />
                  <RequirementsSection item={item} />
                </div>
              }>
              <div className="flex min-w-0 flex-col gap-4">
                <Section
                  title={t('backlog:details')}
                  summary={item.tags.length > 0 ? item.tags.join(' ') : undefined}
                  defaultOpen={!item.specced || finished}
                  keepOpen={formDirty}>
                  {finished ? (
                    <p className="text-[13px] leading-relaxed whitespace-pre-wrap text-text-2">
                      {stripAttachments(item.body).trim() || t('backlog:noDescription')}
                    </p>
                  ) : (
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
                  )}
                </Section>
                <OrderSection projectId={projectId} item={item} readOnly={finished} />
                <FactsSection item={item} current={current} />
              </div>
              {error ? <p className="text-[12.5px] mt-3 text-fail">{errorText(error)}</p> : null}
            </SplitView>
          </div>
          <div className="flex flex-wrap justify-between gap-2 border-t border-line px-6 py-3">
            <div className="flex flex-wrap gap-2">
              {finished ? (
                <>
                  <Button
                    size="sm"
                    icon={RotateCcw}
                    disabled={pending}
                    title={t('backlog:reopenTitle')}
                    onClick={() =>
                      confirm.ask({
                        title: t('backlog:reopenQuestion'),
                        body: t('backlog:reopenBody'),
                        confirmLabel: t('backlog:reopen'),
                        tone: 'primary',
                        onConfirm: () => reopen.mutate({ itemId: item.id }),
                      })
                    }>
                    {t('backlog:reopen')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Undo2}
                    disabled={pending}
                    title={t('backlog:restartTitle')}
                    onClick={() =>
                      confirm.ask({
                        title: t('backlog:restartQuestion'),
                        body: t('backlog:restartBody'),
                        confirmLabel: t('backlog:restartConfirm'),
                        onConfirm: () => restart.mutate({ itemId: item.id }),
                      })
                    }>
                    {t('backlog:restart')}
                  </Button>
                </>
              ) : (
                <>
                  {item.specced ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Undo2}
                      disabled={pending}
                      onClick={() =>
                        confirm.ask({
                          title: t('backlog:resetSpecQuestion'),
                          body: t('backlog:resetSpecBody'),
                          confirmLabel: t('backlog:resetSpecConfirm'),
                          onConfirm: () => resetSpec.mutate({ itemId: item.id }),
                        })
                      }>
                      {t('backlog:resetSpec')}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Ban}
                    disabled={pending}
                    onClick={() =>
                      confirm.ask({
                        title: t('backlog:blockQuestion'),
                        body: t('backlog:blockBody'),
                        confirmLabel: t('backlog:block'),
                        onConfirm: () =>
                          block.mutate({ itemId: item.id, reason: t('backlog:blockedByHuman') }),
                      })
                    }>
                    {t('backlog:block')}
                  </Button>
                </>
              )}
            </div>
            <Button
              size="sm"
              variant="danger"
              icon={Trash2}
              disabled={pending}
              onClick={() =>
                confirm.ask({
                  title: t('backlog:deleteTaskQuestion'),
                  body: t('backlog:deleteTaskBody', { title: item.title }),
                  confirmLabel: t('backlog:delete'),
                  onConfirm: () => remove.mutate({ itemId: item.id }, { onSuccess: onClose }),
                })
              }>
              {t('backlog:deleteTask')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title={t('backlog:closeQuestion')}
        confirmLabel={t('backlog:close')}
        onConfirm={() => {
          setConfirmClose(false);
          onClose();
        }}>
        {t('backlog:unsaved')}
      </ConfirmDialog>
      {confirm.dialog}
    </Dialog.Root>
  );
}

// Порядок задачи: после каких задач её брать («аудит → решения по нему»). Задача ждёт, пока каждая из них не будет
// сделана (а при параллельной работе — слита); итог предшественницы агент получает в промпте
function OrderSection({
  projectId,
  item,
  readOnly,
}: {
  projectId: string;
  item: BacklogItemRecord;
  readOnly: boolean;
}) {
  const id = useId();
  const backlog = useBacklog(projectId);
  const setAfter = useAction('backlog.setAfter', () => [keys.backlog(projectId)]);
  const update = useAction('backlog.update', () => [keys.backlog(projectId)]);
  const solo = item.tags.includes(SOLO_TAG);
  const checked = item.tags.includes(CHECK_TAG);
  const checkScope = useProject(projectId).data?.config?.workflow.humanCheck.scope ?? 'marked';
  const toggleTag = (tag: string, on: boolean): void =>
    update.mutate({
      itemId: item.id,
      tags: on ? [...item.tags, tag] : item.tags.filter(entry => entry !== tag),
    });
  const options = (backlog.data ?? []).filter(
    entry => entry.id !== item.id && !item.after.includes(entry.id),
  );
  const change = (after: string[]): void => setAfter.mutate({ itemId: item.id, after });
  return (
    <Section
      title={t('backlog:order.title')}
      summary={
        item.after.length > 0 ? t('backlog:order.summary', { count: item.after.length }) : undefined
      }
      defaultOpen={item.after.length > 0 || solo || checked}>
      <div className="flex flex-col gap-3">
        <p className="text-[12.5px] leading-relaxed text-text-3">{t('backlog:order.about')}</p>
        <HowItWorks
          storageKey="task-order"
          title={t('backlog:order.howTitle')}
          steps={[
            t('backlog:order.how1'),
            t('backlog:order.how2'),
            t('backlog:order.how3'),
            t('backlog:order.how4'),
          ]}
        />
        {item.after.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
            {item.after.map(after => (
              <AfterRow
                key={after}
                projectId={projectId}
                itemId={after}
                readOnly={readOnly}
                onRemove={() => change(item.after.filter(entry => entry !== after))}
              />
            ))}
          </ul>
        ) : null}
        {!readOnly && options.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-after`} className="text-[12.5px] text-text-2">
              {t('backlog:order.add')}
            </label>
            <Select
              id={`${id}-after`}
              value=""
              disabled={setAfter.isPending}
              onChange={event => {
                if (event.target.value) change([...item.after, event.target.value]);
              }}>
              <option value="">{t('backlog:order.choose')}</option>
              {options.map(option => (
                <option key={option.id} value={option.id}>
                  {option.title}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        {setAfter.error ? (
          <p className="text-[12.5px] text-fail">{errorText(setAfter.error)}</p>
        ) : null}
        {!readOnly ? (
          <Switch
            id={`${id}-solo`}
            checked={solo}
            onChange={value => toggleTag(SOLO_TAG, value)}
            label={t('backlog:order.solo')}
            description={t('backlog:order.soloAbout')}
          />
        ) : null}
        {!readOnly ? (
          <Switch
            id={`${id}-no-browser`}
            checked={item.tags.includes(NO_BROWSER_TAG)}
            onChange={value => toggleTag(NO_BROWSER_TAG, value)}
            label={t('backlog:order.noBrowser')}
            description={t('backlog:order.noBrowserAbout')}
          />
        ) : null}
        {readOnly ? null : checkScope === 'all' ? (
          <p className="text-[12.5px] leading-relaxed text-text-3">{t('backlog:check.allAbout')}</p>
        ) : (
          <Switch
            id={`${id}-check`}
            checked={checked}
            onChange={value => toggleTag(CHECK_TAG, value)}
            label={t('backlog:check.mine')}
            description={t('backlog:check.mineAbout')}
          />
        )}
        {update.error ? <p className="text-[12.5px] text-fail">{errorText(update.error)}</p> : null}
      </div>
    </Section>
  );
}

// Предшественница в порядке задачи: название, состояние и кнопка убрать
function AfterRow({
  projectId,
  itemId,
  readOnly,
  onRemove,
}: {
  projectId: string;
  itemId: string;
  readOnly: boolean;
  onRemove: () => void;
}) {
  const entry = useBacklogItem(projectId, itemId);
  const item = entry.data;
  const state = !item
    ? entry.isSuccess
      ? 'deleted'
      : null
    : item.status === 'done'
      ? item.check === 'pending'
        ? 'checking'
        : item.merge === 'pending' || item.merge === 'failed'
          ? 'merging'
          : 'done'
      : item.status;
  return (
    <li className="flex items-center gap-2 rounded-md border border-line bg-sunken px-2.5 py-1.5">
      <span className="min-w-0 flex-1 truncate text-[13px]">{item?.title ?? '…'}</span>
      {state ? (
        <span
          className={`shrink-0 text-[12px] ${state === 'done' || state === 'deleted' ? 'text-ok' : state === 'blocked' ? 'text-fail' : 'text-text-3'}`}>
          {t(`backlog:order.state.${state}`)}
        </span>
      ) : null}
      {!readOnly ? (
        <IconButton icon={X} label={t('backlog:order.remove')} onClick={onRemove} />
      ) : null}
    </li>
  );
}

// Раздел окна задачи: заголовок с кратким итогом справа, содержимое сворачивается. keepOpen — не дать свернуть,
// пока внутри несохранённая правка
function Section({
  title,
  summary,
  action,
  defaultOpen = true,
  keepOpen = false,
  children,
}: {
  title: string;
  summary?: ReactNode;
  action?: ReactNode;
  defaultOpen?: boolean;
  keepOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const shown = open || keepOpen;
  return (
    <section className="rounded-lg border border-line-strong bg-raised shadow-card">
      <div className="flex items-center gap-2 px-4 py-3">
        <button
          type="button"
          aria-expanded={shown}
          disabled={keepOpen}
          onClick={() => setOpen(value => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronRight
            className={`size-4 shrink-0 text-text-3 transition-transform ${shown ? 'rotate-90' : ''}`}
            aria-hidden
          />
          <h3 className="shrink-0 text-[14px] font-semibold text-text">{title}</h3>
          {summary ? (
            <span className="min-w-0 truncate rounded-full bg-sunken px-2 py-0.5 text-[12px] text-text-2">
              {summary}
            </span>
          ) : null}
        </button>
        {action}
      </div>
      {shown ? <div className="border-t border-line px-4 py-3">{children}</div> : null}
    </section>
  );
}

// Подзадачи: прогресс, список с правкой на месте и быстрое добавление строкой (Enter — добавить, подробности — потом
// в самой подзадаче). onDirtyChange — есть несохранённый ввод: окно спросит перед закрытием
function SubtasksSection({
  projectId,
  item,
  readOnly,
  onDirtyChange,
}: {
  projectId: string;
  item: BacklogItemRecord;
  // Задача закрыта: подзадачи только для просмотра
  readOnly: boolean;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const add = useAction('backlog.addSubtasks', () => [keys.backlog(projectId)]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editDirty, setEditDirty] = useState(false);
  const inputId = useId();
  const done = item.subtasks.filter(subtask => subtask.status === 'done').length;
  const total = item.subtasks.length;
  useEffect(() => {
    onDirtyChange(draft.trim().length > 0 || editDirty);
  }, [draft, editDirty, onDirtyChange]);
  const submit = (): void => {
    const title = draft.trim();
    if (!title || add.isPending) return;
    add.mutate(
      { itemId: item.id, tasks: [{ title, body: '', tags: [] }] },
      { onSuccess: () => setDraft('') },
    );
  };
  return (
    <Section
      title={t('backlog:subtasks')}
      summary={total > 0 ? t('backlog:ofTotal', { done, total }) : t('backlog:none')}
      action={
        readOnly ? undefined : (
          <Button
            size="sm"
            variant="ghost"
            icon={Plus}
            onClick={() => document.getElementById(inputId)?.focus()}>
            {t('backlog:subtask')}
          </Button>
        )
      }>
      <div className="flex flex-col gap-3 text-[13px] leading-relaxed">
        {total > 0 ? (
          <div className="h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <div
              className="h-full rounded-full bg-ok transition-[width]"
              style={{ width: `${Math.round((done / total) * 100)}%` }}
            />
          </div>
        ) : (
          <p className="text-text-3">{t('backlog:noSubtasks')}</p>
        )}
        {total > 0 ? (
          <ol className="flex flex-col gap-0.5">
            {item.subtasks.map((subtask, index) => (
              <SubtaskRow
                key={subtask.id}
                projectId={projectId}
                subtask={subtask}
                index={index}
                readOnly={readOnly}
                editing={editing === subtask.id}
                onEdit={() => setEditing(subtask.id)}
                onEditEnd={() => {
                  setEditing(null);
                  setEditDirty(false);
                }}
                onEditDirty={setEditDirty}
              />
            ))}
          </ol>
        ) : null}
        {readOnly ? null : (
          <div className="flex gap-2">
            <Input
              id={inputId}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submit();
                }
                if (event.key === 'Escape' && draft) {
                  event.stopPropagation();
                  setDraft('');
                }
              }}
              placeholder={t('backlog:newSubtask')}
              aria-label={t('backlog:newSubtaskLabel')}
            />
            <Button icon={Plus} busy={add.isPending} disabled={!draft.trim()} onClick={submit}>
              {t('backlog:add')}
            </Button>
          </div>
        )}
        {add.error ? <p className="text-[12.5px] text-fail">{errorText(add.error)}</p> : null}
      </div>
    </Section>
  );
}

// Требования продакт-менеджера: зачем задача, проверяемые требования и что не входит
function RequirementsSection({ item }: { item: BacklogItemRecord }) {
  if (!item.goal && item.requirements.length === 0) return null;
  return (
    <Section
      title={t('backlog:pmRequirements')}
      summary={item.requirements.length > 0 ? String(item.requirements.length) : undefined}>
      <div className="flex flex-col gap-3 text-[13px] leading-relaxed text-text-2">
        {item.goal ? (
          <p className="rounded-md bg-sunken px-3 py-2">
            <span className="font-medium text-text">{t('backlog:why')}</span>
            {item.goal}
          </p>
        ) : null}
        {item.requirements.length > 0 ? (
          <ol className="flex flex-col gap-1">
            {item.requirements.map(requirement => (
              <li key={requirement.id} className="flex gap-2">
                <span className="w-8 shrink-0 font-mono text-[12px] text-text-3">
                  {requirement.id}
                </span>
                <span className="min-w-0">{requirement.text}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {item.outOfScope.length > 0 ? (
          <div>
            <p className="text-[12px] font-medium text-text-3">{t('backlog:outOfScope')}</p>
            <ul className="mt-0.5 flex flex-col gap-0.5 text-text-3">
              {item.outOfScope.map(entry => (
                <li key={entry}>— {entry}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

// Сведения о ходе задачи: статус, ветка, круги приёмки и что вернули в последний раз
function FactsSection({ item, current }: { item: BacklogItemRecord; current: boolean }) {
  const facts: { label: string; value: ReactNode }[] = [
    {
      label: t('backlog:facts.status'),
      value:
        item.status === 'done'
          ? item.finishedAt
            ? t('backlog:facts.doneAt', { at: new Date(item.finishedAt).toLocaleString(intlTag()) })
            : t('backlog:facts.done')
          : item.status === 'blocked'
            ? item.note
              ? t('backlog:facts.blockedWhy', { note: item.note })
              : t('backlog:facts.blocked')
            : current
              ? t('backlog:facts.current')
              : t('backlog:facts.waiting'),
    },
    {
      label: t('backlog:facts.requirements'),
      value: item.specced ? t('backlog:facts.written') : t('backlog:facts.notYet'),
    },
    {
      label: t('backlog:facts.returns'),
      value: t('backlog:facts.returnsValue', { review: item.reviewReturns, pm: item.pmReturns }),
    },
  ];
  if (item.branch)
    facts.push({
      label: t('backlog:facts.branch'),
      value: <span className="font-mono">{item.branch}</span>,
    });
  return (
    <Section title={t('backlog:facts.title')}>
      <div className="flex flex-col gap-3 text-[13px]">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
          {facts.map(fact => (
            <Fragment key={fact.label}>
              <dt className="text-text-3">{fact.label}</dt>
              <dd className="min-w-0 break-words text-text-2">{fact.value}</dd>
            </Fragment>
          ))}
        </dl>
        {item.lastReturned.length > 0 ? (
          <div className="rounded-md border border-warn/30 bg-warn-soft px-3 py-2">
            <p className="text-[12px] font-medium text-warn">{t('backlog:lastReturned')}</p>
            <ul className="mt-1 flex flex-col gap-0.5 text-[12.5px] text-text-2">
              {item.lastReturned.map(title => (
                <li key={title}>— {title}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

// Подзадача: щелчок раскрывает подробности и заметку агента, карандаш — правка названия и подробностей на месте
function SubtaskRow({
  projectId,
  subtask,
  index,
  readOnly,
  editing,
  onEdit,
  onEditEnd,
  onEditDirty,
}: {
  projectId: string;
  subtask: SubtaskRecord;
  index: number;
  readOnly: boolean;
  editing: boolean;
  onEdit: () => void;
  onEditEnd: () => void;
  onEditDirty: (dirty: boolean) => void;
}) {
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const status = useAction('backlog.subtaskStatus', invalidate);
  const remove = useAction('backlog.removeSubtask', invalidate);
  const update = useAction('backlog.updateSubtask', invalidate);
  // Переделать подзадачу закрытой задачи: задача вернётся в бэклог, снова откроется только эта подзадача
  const redo = useAction('backlog.redoSubtask', invalidate);
  const confirm = useConfirm();
  const [expanded, setExpanded] = useState(false);
  const [title, setTitle] = useState(subtask.title);
  const [body, setBody] = useState(subtask.body);
  const busy = status.isPending || remove.isPending || update.isPending;
  const dirty = title !== subtask.title || body !== subtask.body;
  useEffect(() => {
    if (editing) onEditDirty(dirty);
  }, [editing, dirty, onEditDirty]);
  const markTone =
    subtask.status === 'done'
      ? 'text-ok'
      : subtask.status === 'blocked'
        ? 'text-fail'
        : 'text-text-3';
  const cancel = (): void => {
    setTitle(subtask.title);
    setBody(subtask.body);
    onEditEnd();
  };
  const save = (): void => {
    if (!title.trim()) return;
    update.mutate(
      { subtaskId: subtask.id, title: title.trim(), body: body.trim() },
      { onSuccess: onEditEnd },
    );
  };
  if (editing)
    return (
      <li className="flex flex-col gap-2 rounded-md border border-ink/40 bg-raised p-2.5">
        <Input
          autoFocus
          value={title}
          aria-label={t('backlog:subtaskTitle')}
          onChange={event => setTitle(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            }
          }}
        />
        <Textarea
          rows={3}
          value={body}
          aria-label={t('backlog:subtaskDetails')}
          placeholder={t('backlog:subtaskDetailsPlaceholder')}
          onChange={event => setBody(event.target.value)}
        />
        {update.error ? <p className="text-[12.5px] text-fail">{errorText(update.error)}</p> : null}
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={cancel}>
            {t('backlog:cancel')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            busy={update.isPending}
            disabled={!title.trim() || !dirty}
            onClick={save}>
            {t('backlog:save')}
          </Button>
        </div>
      </li>
    );
  const details = subtask.body || subtask.note;
  return (
    <li className="group/sub rounded-md transition-colors hover:bg-sunken">
      <div className="flex items-start gap-2 px-1.5 py-1">
        <span className={`w-4 shrink-0 text-center ${markTone}`} aria-hidden>
          {STATUS_MARK[subtask.status]}
        </span>
        <button
          type="button"
          aria-expanded={details ? expanded : undefined}
          onClick={() => {
            if (details) setExpanded(value => !value);
            else if (!readOnly) onEdit();
          }}
          className="min-w-0 flex-1 cursor-pointer text-left">
          <span
            className={`text-[13.5px] ${subtask.status === 'open' ? 'font-medium text-text' : 'text-text-2'}`}>
            <span className="mr-1.5 font-mono text-[12px] text-text-3">{index + 1}.</span>
            {subtask.title}
          </span>
          <span
            className={`ml-2 inline-block rounded px-1.5 py-px text-[11px] whitespace-nowrap ${ORIGIN_TONE[subtask.origin]}`}>
            {originLabel(subtask.origin)}
          </span>
        </button>
        {readOnly ? (
          <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within/sub:opacity-100 group-hover/sub:opacity-100">
            <Button
              size="sm"
              variant="ghost"
              icon={RotateCcw}
              disabled={redo.isPending}
              onClick={() =>
                confirm.ask({
                  title: t('backlog:redoQuestion'),
                  body: t('backlog:redoSubtaskBody', { title: subtask.title }),
                  confirmLabel: t('backlog:redo'),
                  tone: 'primary',
                  onConfirm: () => redo.mutate({ subtaskId: subtask.id }),
                })
              }>
              {t('backlog:redo')}
            </Button>
          </div>
        ) : null}
        {readOnly ? null : (
          <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within/sub:opacity-100 group-hover/sub:opacity-100">
            <IconButton icon={Pencil} label={t('backlog:edit')} disabled={busy} onClick={onEdit} />
            {subtask.status === 'open' ? (
              <IconButton
                icon={Check}
                label={t('backlog:markDone')}
                disabled={busy}
                onClick={() => status.mutate({ subtaskId: subtask.id, status: 'done' })}
              />
            ) : (
              <IconButton
                icon={RotateCcw}
                label={t('backlog:reopen')}
                disabled={busy}
                onClick={() => status.mutate({ subtaskId: subtask.id, status: 'open' })}
              />
            )}
            <IconButton
              icon={Trash2}
              label={t('backlog:deleteSubtask')}
              disabled={busy}
              className="hover:text-fail"
              onClick={() =>
                confirm.ask({
                  title: t('backlog:deleteSubtaskQuestion'),
                  body: t('backlog:deleteSubtaskBody', { title: subtask.title }),
                  confirmLabel: t('backlog:delete'),
                  onConfirm: () => remove.mutate({ subtaskId: subtask.id }),
                })
              }
            />
          </div>
        )}
      </div>
      {expanded && details ? (
        <div className="flex flex-col gap-1.5 pr-2 pb-2 pl-8 text-[12.5px] leading-relaxed">
          {subtask.body ? <p className="whitespace-pre-wrap text-text-2">{subtask.body}</p> : null}
          {subtask.note ? (
            <p className="rounded bg-sunken px-2 py-1 text-text-3">
              <span className="font-medium text-text-2">{t('backlog:agentNote')}</span>
              {subtask.note}
            </p>
          ) : null}
        </div>
      ) : null}
      {confirm.dialog}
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

function History({
  projectId,
  status,
  query,
  onOpen,
}: {
  projectId: string;
  status: 'done' | 'blocked';
  query: string;
  onOpen: (itemId: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(PAGE_SIZE);
  // Новый поиск начинается с первой страницы
  const [searched, setSearched] = useState(query);
  if (searched !== query) {
    setSearched(query);
    setPage(0);
  }
  const history = useBacklogHistory(projectId, status, page, size, query);
  const invalidate = (): readonly (readonly unknown[])[] => [keys.backlog(projectId)];
  const reopen = useAction('backlog.reopen', invalidate);
  const confirm = useConfirm();
  const remove = useAction('backlog.remove', invalidate);
  const items = history.data?.items ?? [];
  const error = reopen.error ?? remove.error;
  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <Banner tone="fail" title={t('backlog:notChangedShort')}>
          {errorText(error)}
        </Banner>
      ) : null}
      {history.isSuccess && items.length === 0 ? (
        <p className="rounded-lg border border-line bg-raised px-5 py-8 text-center text-[13.5px] text-text-2">
          {query
            ? t('backlog:history.nothing')
            : status === 'done'
              ? t('backlog:history.noDone')
              : t('backlog:history.noBlocked')}
        </p>
      ) : null}
      <ol className="flex flex-col gap-1.5">
        {items.map(item => (
          <li
            key={item.id}
            onClick={() => onOpen(item.id)}
            className="group flex cursor-pointer items-start gap-3 rounded-lg border border-line bg-raised px-4 py-2.5 shadow-card transition-[border-color,box-shadow] hover:border-line-strong hover:shadow-pop">
            <span
              className={`mt-0.5 w-4 shrink-0 text-center ${status === 'done' ? 'text-ok' : 'text-fail'}`}
              aria-hidden>
              {STATUS_MARK[status]}
            </span>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={event => {
                  event.stopPropagation();
                  onOpen(item.id);
                }}
                className="cursor-pointer text-left text-[13.5px] font-medium">
                {item.title}
              </button>
              {item.note ? <p className="text-[12.5px] text-text-3">{item.note}</p> : null}
              <p className="text-[12px] text-text-3">
                {item.subtasks.length > 0
                  ? t('backlog:subtasksProgress', {
                      done: item.subtasks.filter(entry => entry.status === 'done').length,
                      total: item.subtasks.length,
                    })
                  : ''}
                {item.subtasks.length > 0 && item.finishedAt ? ' · ' : ''}
                {item.finishedAt ? new Date(item.finishedAt).toLocaleString() : ''}
              </p>
            </div>
            <div
              className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
              onClick={event => event.stopPropagation()}>
              <IconButton
                icon={RotateCcw}
                label={t('backlog:reopenHistory')}
                disabled={reopen.isPending}
                onClick={() =>
                  confirm.ask({
                    title: t('backlog:reopenQuestion'),
                    body: t('backlog:reopenHistoryBody', { title: item.title }),
                    confirmLabel: t('backlog:reopen'),
                    tone: 'primary',
                    onConfirm: () => reopen.mutate({ itemId: item.id }),
                  })
                }
              />
              <IconButton
                icon={Trash2}
                label={t('backlog:deleteHistory')}
                disabled={remove.isPending}
                className="hover:text-fail"
                onClick={() =>
                  confirm.ask({
                    title: t('backlog:deleteHistoryQuestion'),
                    body: t('backlog:deleteHistoryBody', { title: item.title }),
                    confirmLabel: t('backlog:delete'),
                    onConfirm: () => remove.mutate({ itemId: item.id }),
                  })
                }
              />
            </div>
          </li>
        ))}
      </ol>
      {confirm.dialog}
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
        aria-label={t('backlog:pasteLabel')}
        placeholder={t('backlog:pastePlaceholder')}
        className="font-mono text-[12.5px]"
      />
      {importTasks.error ? (
        <p className="text-[12.5px] text-fail">{errorText(importTasks.error)}</p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          {t('backlog:cancel')}
        </Button>
        <Button busy={importTasks.isPending} disabled={!text.trim()} onClick={() => submit('top')}>
          {t('backlog:top')}
        </Button>
        <Button
          variant="primary"
          busy={importTasks.isPending}
          disabled={!text.trim()}
          onClick={() => submit('bottom')}>
          {t('backlog:bottom')}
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
          subtask ? t('backlog:form.subtaskPlaceholder') : t('backlog:form.taskPlaceholder')
        }
        aria-label={subtask ? t('backlog:form.subtask') : t('backlog:form.task')}
      />
      <AttachDropZone attachments={attachments}>
        <Textarea
          value={body}
          onChange={event => setBody(event.target.value)}
          rows={embedded ? 12 : 3}
          placeholder={t('backlog:form.detailsPlaceholder')}
          aria-label={t('backlog:form.details')}
        />
      </AttachDropZone>
      <AttachBar projectId={projectId} attachments={attachments} />
      {allTags.length > 0 ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('backlog:form.tags')}>
          <span className="mr-1 text-[12.5px] text-text-3">{t('backlog:form.tags')}</span>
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
            {t('backlog:cancel')}
          </Button>
        )}
        {embedded && !dirty ? null : initial || subtask ? (
          <Button variant="primary" type="submit" busy={busy} disabled={!valid}>
            {initial ? t('backlog:save') : t('backlog:add')}
          </Button>
        ) : (
          <>
            <Button busy={busy} disabled={!valid} onClick={() => submit('top')}>
              {t('backlog:top')}
            </Button>
            <Button variant="primary" type="submit" busy={busy} disabled={!valid}>
              {t('backlog:bottom')}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
