import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Check,
  Code2,
  GripVertical,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { z } from 'zod';

import { joinBacklog, segmentBacklog } from '@shared/backlog';
import type { BacklogMark, BacklogSegment, BacklogTask } from '@shared/backlog';
import { attachmentRef } from '@shared/loop';

import {
  AttachBar,
  AttachDropZone,
  AttachmentChip,
  attachmentLines,
  attachmentsIn,
  stripAttachments,
  useAttachments,
} from '../components/attachments';
import { LoadMore, useRevealed } from '../components/infinite-list';
import { MarkdownEditor } from '../components/markdown-editor';
import { Banner, Button, IconButton, Input, Textarea } from '../components/ui';
import { call, errorText } from '../lib/api';
import { keys, useLoopFile, useProject } from '../lib/queries';
import { useFileDraft } from '../lib/use-file-draft';

type Mode = 'list' | 'raw';

export function BacklogScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const [mode, setMode] = useState<Mode>('list');
  return (
    <div className="mx-auto flex max-w-[980px] flex-col gap-5 px-8 py-6">
      <div className="flex items-center justify-between gap-4">
        <p className="max-w-[62ch] text-[13.5px] leading-relaxed text-text-2">
          Порядок — это приоритет: цикл всегда берёт первую открытую задачу. Сделанные и
          заблокированные задачи цикл сам переносит в done.md и blocked.md.
        </p>
        <div
          className="flex shrink-0 rounded-md border border-line bg-raised p-0.5"
          role="group"
          aria-label="Вид">
          <button
            type="button"
            aria-pressed={mode === 'list'}
            onClick={() => setMode('list')}
            className="flex items-center gap-1.5 rounded px-2.5 py-1 text-[12.5px] text-text-2 aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
            <ListChecks className="size-3.5" aria-hidden />
            Список
          </button>
          <button
            type="button"
            aria-pressed={mode === 'raw'}
            onClick={() => setMode('raw')}
            className="flex items-center gap-1.5 rounded px-2.5 py-1 text-[12.5px] text-text-2 aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
            <Code2 className="size-3.5" aria-hidden />
            Markdown
          </button>
        </div>
      </div>
      {mode === 'list' ? <TaskList projectId={projectId} /> : <RawBacklog projectId={projectId} />}
    </div>
  );
}

function RawBacklog({ projectId }: { projectId: string }) {
  const draft = useFileDraft(projectId, 'backlog');
  return (
    <div className="flex flex-col gap-3">
      {draft.stale ? (
        <Banner tone="warn" title="Цикл изменил бэклог, пока ты его правил">
          Сохранение будет отклонено. Скопируй свою правку, отмени черновик и внеси её в свежую
          версию.
        </Banner>
      ) : null}
      {draft.save.error ? (
        <Banner tone="fail" title="Не сохранилось">
          {errorText(draft.save.error)}
        </Banner>
      ) : null}
      <MarkdownEditor
        value={draft.value}
        onChange={draft.edit}
        label="backlog.md"
        minHeight="520px"
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={!draft.dirty} onClick={draft.discard}>
          Отменить правки
        </Button>
        <Button
          variant="primary"
          disabled={!draft.dirty}
          busy={draft.save.isPending}
          onClick={() => draft.save.mutate(draft.value)}>
          Сохранить
        </Button>
      </div>
    </div>
  );
}

// Каждое действие перечитывает файл и пишет его с версией: правка агента между ними не затирается
function useBacklogEdit(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (change: (segments: BacklogSegment[]) => BacklogSegment[]) => {
      const current = await call('files.read', { projectId, key: 'backlog' });
      const next = joinBacklog(change(segmentBacklog(current.content)));
      return call('files.write', {
        projectId,
        key: 'backlog',
        content: next,
        baseMtimeMs: current.mtimeMs,
      });
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: keys.file(projectId, 'backlog') }),
        client.invalidateQueries({ queryKey: keys.projects }),
      ]);
    },
  });
}

function sameTask(a: BacklogTask, b: BacklogTask): boolean {
  return a.title === b.title && a.body === b.body && a.mark === b.mark;
}

function TaskList({ projectId }: { projectId: string }) {
  const file = useLoopFile(projectId, 'backlog');
  const project = useProject(projectId);
  const edit = useBacklogEdit(projectId);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const segments = useMemo(() => segmentBacklog(file.data?.content ?? ''), [file.data?.content]);
  const tasks = segments.flatMap(segment => (segment.kind === 'task' ? [segment.task] : []));
  const firstOpen = tasks.find(task => task.mark === 'open');
  const revealed = useRevealed(tasks, projectId);
  const tagRules = project.data?.config?.tagRules ?? [];

  const replace = (target: BacklogTask, next: BacklogTask | null): void => {
    edit.mutate(list =>
      list.flatMap(segment => {
        if (segment.kind !== 'task' || !sameTask(segment.task, target)) return [segment];
        return next ? [{ kind: 'task', task: next }] : [];
      }),
    );
  };

  const move = (target: BacklogTask, direction: -1 | 1): void => {
    edit.mutate(list => {
      const slots = list.flatMap((segment, index) => (segment.kind === 'task' ? [index] : []));
      const position = slots.findIndex(index => {
        const segment = list[index];
        return segment?.kind === 'task' && sameTask(segment.task, target);
      });
      const from = slots[position];
      const to = slots[position + direction];
      if (from === undefined || to === undefined) return list;
      const copy = [...list];
      const a = copy[from];
      const b = copy[to];
      if (!a || !b) return list;
      copy[from] = b;
      copy[to] = a;
      return copy;
    });
  };

  // Перетаскивание: задача встаёт перед целевой. Файл перечитывается, запись с версией — правку агента не затрём
  const moveBefore = (dragged: BacklogTask, target: BacklogTask): void => {
    if (sameTask(dragged, target)) return;
    edit.mutate(list => {
      const from = list.findIndex(
        segment => segment.kind === 'task' && sameTask(segment.task, dragged),
      );
      const moving = list[from];
      if (from === -1 || !moving) return list;
      const rest = list.filter((_, index) => index !== from);
      const to = rest.findIndex(
        segment => segment.kind === 'task' && sameTask(segment.task, target),
      );
      if (to === -1) return list;
      return [...rest.slice(0, to), moving, ...rest.slice(to)];
    });
  };

  const add = (task: BacklogTask, where: 'top' | 'bottom'): void => {
    edit.mutate(list => {
      const slots = list.flatMap((segment, index) => (segment.kind === 'task' ? [index] : []));
      const copy = [...list];
      const entry: BacklogSegment = { kind: 'task', task };
      if (slots.length === 0) copy.push(entry);
      else if (where === 'top') copy.splice(slots[0] ?? 0, 0, entry);
      else copy.splice((slots.at(-1) ?? copy.length - 1) + 1, 0, entry);
      return copy;
    });
    setEditing(null);
  };

  return (
    <div className="flex flex-col gap-3">
      {edit.error ? (
        <Banner tone="fail" title="Бэклог не изменён">
          {errorText(edit.error)}
        </Banner>
      ) : null}
      {editing === 'new' ? (
        <TaskForm
          projectId={projectId}
          tags={tagRules.map(rule => rule.tag)}
          onCancel={() => setEditing(null)}
          onSubmit={add}
          busy={edit.isPending}
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong py-3 text-[13.5px] text-text-2 transition-colors hover:border-ink hover:bg-ink-soft hover:text-ink">
          <Plus className="size-4" aria-hidden />
          Добавить задачу
        </button>
      )}
      {file.isSuccess && tasks.length === 0 ? (
        <p className="rounded-lg border border-line bg-raised px-5 py-8 text-center text-[13.5px] leading-relaxed text-text-2">
          Задач нет. Когда цикл найдёт пустой бэклог, он сам проанализирует проект и допишет задачи.
        </p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {revealed.visible.map((task, index) =>
          editing === task.line ? (
            <li key={task.line}>
              <TaskForm
                projectId={projectId}
                initial={task}
                tags={tagRules.map(rule => rule.tag)}
                busy={edit.isPending}
                onCancel={() => setEditing(null)}
                onSubmit={next => {
                  replace(task, next);
                  setEditing(null);
                }}
              />
            </li>
          ) : (
            <TaskRow
              key={`${task.line}-${task.title}`}
              projectId={projectId}
              task={task}
              next={task === firstOpen}
              first={index === 0}
              last={index === tasks.length - 1}
              busy={edit.isPending}
              onMove={direction => move(task, direction)}
              onDropOn={dragged => moveBefore(dragged, task)}
              onMark={mark => replace(task, { ...task, mark })}
              onEdit={() => setEditing(task.line)}
              onDelete={() => replace(task, null)}
            />
          ),
        )}
      </ol>
      <LoadMore hasMore={revealed.hasMore} onMore={revealed.more} />
    </div>
  );
}

const MARK_STYLE: Record<BacklogMark, string> = {
  open: 'border-line bg-raised',
  done: 'border-ok/30 bg-ok-soft/60',
  blocked: 'border-fail/30 bg-fail-soft/60',
};

function TaskRow({
  projectId,
  task,
  next,
  first,
  last,
  busy,
  onMove,
  onMark,
  onEdit,
  onDelete,
  onDropOn,
}: {
  projectId: string;
  task: BacklogTask;
  next: boolean;
  first: boolean;
  last: boolean;
  busy: boolean;
  onMove: (direction: -1 | 1) => void;
  onMark: (mark: BacklogMark) => void;
  onEdit: () => void;
  onDelete: () => void;
  onDropOn: (dragged: BacklogTask) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dropTarget, setDropTarget] = useState(false);
  return (
    <li
      draggable={!busy}
      onDragStart={event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-backlog-task', JSON.stringify(task));
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('application/x-backlog-task')) return;
        event.preventDefault();
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={event => {
        event.preventDefault();
        setDropTarget(false);
        const parsed = parseDragged(event.dataTransfer.getData('application/x-backlog-task'));
        if (parsed) onDropOn(parsed);
      }}
      className={`group rounded-lg border shadow-card transition-colors ${MARK_STYLE[task.mark]} ${next ? 'border-ink/50 ring-1 ring-ink/20' : ''} ${dropTarget ? 'border-t-ink border-t-2' : ''}`}>
      <div className="flex items-start gap-3 px-4 py-3">
        <GripVertical
          className="mt-0.5 size-4 shrink-0 cursor-grab text-text-3 opacity-0 transition-opacity group-hover:opacity-100 active:cursor-grabbing"
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {next ? (
              <span className="rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-ink-text">
                следующая
              </span>
            ) : null}
            {task.mark === 'done' ? (
              <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok">
                сделана
              </span>
            ) : null}
            {task.mark === 'blocked' ? (
              <span className="rounded-full bg-fail-soft px-2 py-0.5 text-[11px] font-medium text-fail">
                заблокирована
              </span>
            ) : null}
            {task.tags.map(tag => (
              <span
                key={tag}
                className="rounded border border-line bg-sunken px-1.5 py-0.5 font-mono text-[11px] text-text-2">
                {tag}
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setExpanded(value => !value)}
            aria-expanded={expanded}
            className="mt-1 block w-full text-left">
            <p
              className={`text-[13.5px] leading-relaxed ${task.mark === 'done' ? 'text-text-2' : ''}`}>
              {task.title}
            </p>
            {expanded && stripAttachments(task.body) ? (
              <p className="mt-2 text-[13px] leading-relaxed whitespace-pre-wrap text-text-2">
                {stripAttachments(task.body)}
              </p>
            ) : null}
          </button>
          {attachmentsIn(task.body).length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {attachmentsIn(task.body).map(item => (
                <AttachmentChip
                  key={item.file}
                  projectId={projectId}
                  file={item.file}
                  name={item.name}
                />
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
          <IconButton
            icon={ArrowUp}
            label="Выше"
            disabled={first || busy}
            onClick={() => onMove(-1)}
          />
          <IconButton
            icon={ArrowDown}
            label="Ниже"
            disabled={last || busy}
            onClick={() => onMove(1)}
          />
          <IconButton icon={Pencil} label="Изменить" disabled={busy} onClick={onEdit} />
          {task.mark === 'open' ? (
            <>
              <IconButton
                icon={Check}
                label="Отметить сделанной"
                disabled={busy}
                onClick={() => onMark('done')}
              />
              <IconButton
                icon={Ban}
                label="Заблокировать"
                disabled={busy}
                onClick={() => onMark('blocked')}
              />
            </>
          ) : (
            <IconButton
              icon={RotateCcw}
              label="Вернуть в работу"
              disabled={busy}
              onClick={() => onMark('open')}
            />
          )}
          <IconButton
            icon={Trash2}
            label="Удалить"
            disabled={busy}
            className="hover:text-fail"
            onClick={onDelete}
          />
        </div>
      </div>
    </li>
  );
}

function TaskForm({
  projectId,
  initial,
  tags,
  busy,
  onCancel,
  onSubmit,
}: {
  projectId: string;
  initial?: BacklogTask;
  tags: string[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (task: BacklogTask, where: 'top' | 'bottom') => void;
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
  const submit = (where: 'top' | 'bottom'): void => {
    if (!valid) return;
    onSubmit(
      {
        line: initial?.line ?? -1,
        mark: initial?.mark ?? 'open',
        title: title.trim(),
        body: [body.trim(), attachmentLines(attachments.items)].filter(Boolean).join('\n'),
        tags: selected,
      },
      where,
    );
  };
  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-ink/40 bg-raised p-4 shadow-card"
      onSubmit={event => {
        event.preventDefault();
        submit('bottom');
      }}>
      <Input
        autoFocus
        value={title}
        onChange={event => setTitle(event.target.value)}
        placeholder="Что сделать: одно законченное изменение с проверяемым итогом"
        aria-label="Задача"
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
        <Button variant="ghost" onClick={onCancel}>
          Отмена
        </Button>
        {initial ? (
          <Button variant="primary" type="submit" busy={busy} disabled={!valid}>
            Сохранить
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

const draggedSchema = z.object({
  line: z.number(),
  mark: z.enum(['open', 'done', 'blocked']),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
});

// Данные перетаскивания приходят строкой: проверяются схемой, чужое перетаскивание игнорируется
function parseDragged(raw: string): BacklogTask | null {
  try {
    const parsed = draggedSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
