import type { ApiResult, ProjectSummary } from '@shared/api';
import { parseBacklog } from '@shared/backlog';
import type { BacklogItemRecord, TaskStatus } from '@shared/tasks';

import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { InlineButton, OutgoingMessage } from '../../platform/telegram/telegram-client';
import { t } from '../../shared/i18n';
import type { ApiRouter } from '../ipc/api-router';

import { chunk, cut, tasksCount } from './telegram-format';

const PAGE_SIZE = 8;

// Вид списка в кнопках: фильтр и страница, например «o0» — открытые, первая страница
type Filter = 'o' | 'd' | 'b';
interface View {
  filter: Filter;
  page: number;
}

const FILTERS: Filter[] = ['o', 'd', 'b'];

function statusText(status: TaskStatus): string {
  return t(`telegram:backlog.status.${status}`);
}

export type TaskOp = 'done' | 'open' | 'block' | 'top' | 'del' | 'delok';
const TASK_OPS: readonly string[] = [
  'done',
  'open',
  'block',
  'top',
  'del',
  'delok',
] satisfies TaskOp[];

export function isTaskOp(value: string): value is TaskOp {
  return TASK_OPS.includes(value);
}

// Бэклог в боте: список с фильтрами и страницами, карточка задачи, отметки, порядок и новые задачи.
// Задача в кнопке — её номер в списке фильтра и отпечаток заголовка (id не влезает в 64 байта данных кнопки):
// если список успел измениться, кнопка не тронет чужую задачу
export class TelegramBacklog {
  public constructor(private readonly router: ApiRouter) {}

  public async list(
    project: ProjectSummary,
    viewCode: string,
    notice?: string,
  ): Promise<OutgoingMessage> {
    const view = parseView(viewCode);
    const counts = await this.counts(project);
    if (typeof counts === 'string') return this.failure(project, counts);
    const total = counts[view.filter];
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(view.page, pages - 1);
    const slice = await this.slice(project, view.filter, page * PAGE_SIZE, PAGE_SIZE);
    if (typeof slice === 'string') return this.failure(project, slice);
    const back = `${view.filter}${page}`;

    const lines = [
      t('telegram:backlog.title', { project: escapeHtml(project.name) }),
      `<i>${t(counts.b > 0 ? 'telegram:backlog.countsBlocked' : 'telegram:backlog.counts', {
        tasks: tasksCount(counts.o),
        done: counts.d,
        blocked: counts.b,
      })}</i>`,
      '',
    ];
    if (slice.length === 0)
      lines.push(
        view.filter === 'o' ? t('telegram:backlog.emptyQueue') : t('telegram:backlog.empty'),
      );
    slice.forEach((item, index) => {
      const number = page * PAGE_SIZE + index + 1;
      const next = view.filter === 'o' && number === 1 ? t('telegram:backlog.inWork') : '';
      lines.push(
        `<b>${number}.</b> ${escapeHtml(cut(item.title, 110))}${progress(item)}${tagsLine(item)}${next}`,
      );
    });
    if (notice) lines.push('', `✔︎ ${escapeHtml(notice)}`);

    const buttons: InlineButton[][] = chunk(
      slice.map((item, index) => ({
        text: String(page * PAGE_SIZE + index + 1),
        data: `bt:${project.id}:${page * PAGE_SIZE + index}:${fingerprint(item.title)}:${back}`,
      })),
      4,
    );
    if (pages > 1) {
      buttons.push([
        {
          text: page > 0 ? '‹' : ' ',
          data: page > 0 ? `bl:${project.id}:${view.filter}${page - 1}` : 'nop',
        },
        { text: `${page + 1} / ${pages}`, data: 'nop' },
        {
          text: page < pages - 1 ? '›' : ' ',
          data: page < pages - 1 ? `bl:${project.id}:${view.filter}${page + 1}` : 'nop',
        },
      ]);
    }
    buttons.push(
      FILTERS.map(filter => ({
        text: `${filter === view.filter ? '• ' : ''}${t(`telegram:backlog.filters.${filter}`)} ${counts[filter]}`,
        data: `bl:${project.id}:${filter}0`,
      })),
    );
    buttons.push([
      { text: t('telegram:buttons.project'), data: `card:${project.id}` },
      { text: t('telegram:backlog.add'), data: `ba:${project.id}` },
      { text: '🔄', data: `bl:${project.id}:${back}` },
    ]);
    return { text: lines.join('\n'), buttons };
  }

  // index — номер задачи в списке фильтра из back
  public async task(
    project: ProjectSummary,
    index: number,
    print: string,
    back: string,
    confirmDelete = false,
  ): Promise<OutgoingMessage> {
    const item = await this.find(project, index, print, back);
    if (typeof item === 'string') return this.list(project, back, item);
    const ref = `${project.id}:${index}:${print}:${back}`;
    const open = item.status === 'open';
    const lines = [
      `🗺 <b>${escapeHtml(project.name)}</b> · ${open ? t('telegram:backlog.taskNumber', { number: index + 1 }) : t('telegram:backlog.task')}`,
      '',
      `<b>${escapeHtml(item.title)}</b>`,
    ];
    const meta = [
      statusText(item.status),
      ...(open && index === 0 ? [t('telegram:backlog.inWorkPlain')] : []),
      ...item.tags.map(tag => `#${escapeHtml(tag)}`),
    ];
    lines.push(`<i>${meta.join(' · ')}</i>`);
    if (item.body)
      lines.push(`<blockquote expandable>${escapeHtml(cut(item.body, 2000))}</blockquote>`);
    if (item.note) lines.push(`<i>${escapeHtml(cut(item.note, 500))}</i>`);
    if (item.subtasks.length > 0)
      lines.push(
        '',
        ...item.subtasks
          .slice(0, 15)
          .map(
            subtask =>
              `${subtask.status === 'done' ? '✅' : subtask.status === 'blocked' ? '⛔' : '▫️'} ${escapeHtml(cut(subtask.title, 90))}`,
          ),
      );

    const buttons: InlineButton[][] = [];
    if (confirmDelete) {
      lines.push('', t('telegram:backlog.deleteQuestion'));
      buttons.push([
        { text: t('telegram:backlog.deleteYes'), data: `bx:${ref}:delok` },
        { text: t('telegram:buttons.cancel'), data: `bt:${ref}` },
      ]);
      return { text: lines.join('\n'), buttons };
    }
    if (open) {
      buttons.push([
        { text: t('telegram:backlog.markDone'), data: `bx:${ref}:done` },
        { text: t('telegram:backlog.block'), data: `bx:${ref}:block` },
      ]);
      if (index > 0) buttons.push([{ text: t('telegram:backlog.top'), data: `bx:${ref}:top` }]);
    } else {
      buttons.push([{ text: t('telegram:backlog.reopen'), data: `bx:${ref}:open` }]);
    }
    buttons.push([
      { text: t('telegram:backlog.toList'), data: `bl:${project.id}:${back}` },
      { text: t('telegram:backlog.delete'), data: `bx:${ref}:del` },
    ]);
    return { text: lines.join('\n'), buttons };
  }

  public async apply(
    project: ProjectSummary,
    index: number,
    print: string,
    back: string,
    op: TaskOp,
  ): Promise<OutgoingMessage> {
    if (op === 'del') return this.task(project, index, print, back, true);
    const item = await this.find(project, index, print, back);
    if (typeof item === 'string') return this.list(project, back, item);
    const title = `«${cut(item.title, 60)}» `;
    const result = await this.operate(item.id, op);
    if (!result.ok) return this.list(project, back, result.error.message);
    const done: Record<Exclude<TaskOp, 'del'>, string> = {
      done: t('telegram:backlog.doneNotice', { title }),
      open: t('telegram:backlog.openNotice', { title }),
      block: t('telegram:backlog.blockNotice', { title }),
      top: t('telegram:backlog.topNotice', { title }),
      delok: t('telegram:backlog.deleteNotice', { title }),
    };
    return this.list(project, back, done[op]);
  }

  // Новая задача: первая строка — заголовок (теги в начале: [shard] …), остальное — подробности
  public async add(project: ProjectSummary, text: string): Promise<OutgoingMessage> {
    const [head = '', ...rest] = text.trim().split('\n');
    const draft = parseBacklog(`- [ ] ${head.trim()}`)[0];
    if (!draft?.title) return this.list(project, 'o0', t('telegram:backlog.emptyTitle'));
    const added = await this.router.invoke('backlog.add', {
      projectId: project.id,
      tasks: [{ title: draft.title, body: rest.join('\n').trim(), tags: draft.tags }],
      place: 'bottom',
    });
    if (!added.ok) return this.list(project, 'o0', added.error.message);
    const counts = await this.counts(project);
    const index = typeof counts === 'string' ? -1 : counts.o - 1;
    if (index < 0) return this.list(project, 'o0', t('telegram:backlog.added'));
    const message = await this.task(project, index, fingerprint(draft.title), 'o0');
    return { ...message, text: `${message.text}${t('telegram:backlog.addedNotice')}` };
  }

  public addPrompt(project: ProjectSummary): OutgoingMessage {
    return {
      text: [
        t('telegram:backlog.newTitle', { project: escapeHtml(project.name) }),
        '',
        t('telegram:backlog.newHint'),
        t('telegram:backlog.newTags'),
      ].join('\n'),
      buttons: [[{ text: t('telegram:buttons.cancel'), data: `bl:${project.id}` }]],
    };
  }

  private operate(itemId: string, op: Exclude<TaskOp, 'del'>): Promise<ApiResult<null>> {
    switch (op) {
      case 'delok':
        return this.router.invoke('backlog.remove', { itemId });
      case 'top':
        return this.router.invoke('backlog.move', { itemId, index: 0 });
      case 'open':
        return this.router.invoke('backlog.reopen', { itemId });
      case 'block':
        return this.router.invoke('backlog.block', {
          itemId,
          reason: t('telegram:backlog.blockedReason'),
        });
      // Готово по кнопке: открытые подзадачи закрываются вместе с задачей
      case 'done':
        return this.router.invoke('backlog.close', { itemId });
    }
  }

  private async counts(project: ProjectSummary): Promise<Record<Filter, number> | string> {
    const [open, done, blocked] = await Promise.all([
      this.router.invoke('backlog.open', { projectId: project.id }),
      this.router.invoke('backlog.history', {
        projectId: project.id,
        status: 'done',
        limit: 1,
        offset: 0,
      }),
      this.router.invoke('backlog.history', {
        projectId: project.id,
        status: 'blocked',
        limit: 1,
        offset: 0,
      }),
    ]);
    if (!open.ok) return open.error.message;
    if (!done.ok) return done.error.message;
    if (!blocked.ok) return blocked.error.message;
    return { o: open.value.length, d: done.value.total, b: blocked.value.total };
  }

  private async slice(
    project: ProjectSummary,
    filter: Filter,
    offset: number,
    limit: number,
  ): Promise<BacklogItemRecord[] | string> {
    if (filter === 'o') {
      const open = await this.router.invoke('backlog.open', { projectId: project.id });
      return open.ok ? open.value.slice(offset, offset + limit) : open.error.message;
    }
    const history = await this.router.invoke('backlog.history', {
      projectId: project.id,
      status: filter === 'd' ? 'done' : 'blocked',
      limit,
      offset,
    });
    return history.ok ? history.value.items : history.error.message;
  }

  // Задача по номеру в списке фильтра; строка — почему не нашлась
  private async find(
    project: ProjectSummary,
    index: number,
    print: string,
    back: string,
  ): Promise<BacklogItemRecord | string> {
    if (!Number.isInteger(index) || index < 0) return t('telegram:backlog.changed');
    const found = await this.slice(project, parseView(back).filter, index, 1);
    if (typeof found === 'string') return found;
    const item = found[0];
    return item && fingerprint(item.title) === print ? item : t('telegram:backlog.changed');
  }

  private failure(project: ProjectSummary, message: string): OutgoingMessage {
    return {
      text: t('telegram:backlog.readFailed', {
        project: escapeHtml(project.name),
        error: escapeHtml(message),
      }),
      buttons: [[{ text: t('telegram:buttons.project'), data: `card:${project.id}` }]],
    };
  }
}

function parseView(code: string): View {
  const match = /^([odb])(\d{1,3})$/.exec(code);
  if (!match?.[1] || !match[2]) return { filter: 'o', page: 0 };
  return { filter: match[1] === 'd' ? 'd' : match[1] === 'b' ? 'b' : 'o', page: Number(match[2]) };
}

function tagsLine(item: BacklogItemRecord): string {
  return item.tags.length > 0 ? `  <code>${escapeHtml(item.tags.join(' '))}</code>` : '';
}

function progress(item: BacklogItemRecord): string {
  if (item.subtasks.length === 0) return '';
  const done = item.subtasks.filter(subtask => subtask.status === 'done').length;
  return ` <i>(${done}/${item.subtasks.length})</i>`;
}

// Короткий отпечаток заголовка для данных кнопки (лимит Telegram — 64 байта)
export function fingerprint(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1)
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  return hash.toString(36).slice(0, 4);
}
