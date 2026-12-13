import type { ProjectSummary } from '@shared/api';
import { joinBacklog, parseBacklog, segmentBacklog } from '@shared/backlog';
import type { BacklogMark, BacklogSegment, BacklogTask } from '@shared/backlog';

import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { InlineButton, OutgoingMessage } from '../../platform/telegram/telegram-client';
import type { ApiRouter } from '../ipc/api-router';

import { chunk, cut, tasksCount } from './telegram-format';

const PAGE_SIZE = 8;

// Вид списка в кнопках: фильтр и страница, например «o0» — открытые, первая страница
type Filter = 'o' | 'd' | 'b';
interface View {
  filter: Filter;
  page: number;
}

const FILTER_MARK: Record<Filter, BacklogMark> = { o: 'open', d: 'done', b: 'blocked' };
const FILTERS: { filter: Filter; text: string }[] = [
  { filter: 'o', text: 'В очереди' },
  { filter: 'd', text: 'Готово' },
  { filter: 'b', text: 'Блок' },
];
const MARK_TEXT: Record<BacklogMark, string> = {
  open: '⏳ в очереди',
  done: '✅ готова',
  blocked: '⛔ заблокирована',
};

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
// Задача в кнопке — номер строки и отпечаток заголовка: если агент успел поменять файл, кнопка не тронет чужую задачу.
// Запись — как в окне приложения: перечитать файл и сохранить с его версией, правка агента между ними не затирается
export class TelegramBacklog {
  public constructor(private readonly router: ApiRouter) {}

  public async list(
    project: ProjectSummary,
    viewCode: string,
    notice?: string,
  ): Promise<OutgoingMessage> {
    const file = await this.router.invoke('files.read', { projectId: project.id, key: 'backlog' });
    if (!file.ok) return this.failure(project, file.error.message);
    const view = parseView(viewCode);
    const tasks = parseBacklog(file.value.content);
    const counts = { o: 0, d: 0, b: 0 };
    for (const task of tasks) counts[filterOf(task.mark)] += 1;
    const shown = tasks.filter(task => task.mark === FILTER_MARK[view.filter]);
    const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE));
    const page = Math.min(view.page, pages - 1);
    const slice = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    const back = `${view.filter}${page}`;

    const lines = [
      `🗺 <b>${escapeHtml(project.name)}</b> · бэклог`,
      `<i>${tasksCount(counts.o)} · готово ${counts.d}${counts.b > 0 ? ` · в блоке ${counts.b}` : ''}</i>`,
      '',
    ];
    if (slice.length === 0)
      lines.push(
        view.filter === 'o'
          ? 'Очередь пуста. Добавь задачу кнопкой ниже или запусти планирование.'
          : 'Здесь пока ничего.',
      );
    slice.forEach((task, index) => {
      const number = page * PAGE_SIZE + index + 1;
      const next = view.filter === 'o' && number === 1 ? ' ← <b>следующая</b>' : '';
      lines.push(`<b>${number}.</b> ${escapeHtml(cut(task.title, 110))}${tagsLine(task)}${next}`);
    });
    if (notice) lines.push('', `✔︎ ${escapeHtml(notice)}`);

    const buttons: InlineButton[][] = chunk(
      slice.map((task, index) => ({
        text: String(page * PAGE_SIZE + index + 1),
        data: `bt:${project.id}:${task.line}:${fingerprint(task.title)}:${back}`,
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
      FILTERS.map(item => ({
        text: `${item.filter === view.filter ? '• ' : ''}${item.text} ${counts[item.filter]}`,
        data: `bl:${project.id}:${item.filter}0`,
      })),
    );
    buttons.push([
      { text: '‹ Проект', data: `card:${project.id}` },
      { text: '➕ Задача', data: `ba:${project.id}` },
      { text: '🔄', data: `bl:${project.id}:${back}` },
    ]);
    return { text: lines.join('\n'), buttons };
  }

  public async task(
    project: ProjectSummary,
    line: number,
    print: string,
    back: string,
    confirmDelete = false,
  ): Promise<OutgoingMessage> {
    const file = await this.router.invoke('files.read', { projectId: project.id, key: 'backlog' });
    if (!file.ok) return this.failure(project, file.error.message);
    const tasks = parseBacklog(file.value.content);
    const task = tasks.find(item => item.line === line && fingerprint(item.title) === print);
    if (!task) return this.list(project, back, 'Бэклог успел измениться — вот свежий список');
    const open = tasks.filter(item => item.mark === 'open');
    const position = open.indexOf(task);
    const ref = `${project.id}:${task.line}:${print}:${back}`;

    const lines = [
      `🗺 <b>${escapeHtml(project.name)}</b> · ${position >= 0 ? `задача ${position + 1} из ${open.length}` : 'задача'}`,
      '',
      `<b>${escapeHtml(task.title)}</b>`,
    ];
    const meta = [
      MARK_TEXT[task.mark],
      ...(position === 0 ? ['следующая в работу'] : []),
      ...task.tags.map(tag => `#${escapeHtml(tag)}`),
    ];
    lines.push(`<i>${meta.join(' · ')}</i>`);
    if (task.body)
      lines.push(`<blockquote expandable>${escapeHtml(cut(task.body, 3000))}</blockquote>`);

    const buttons: InlineButton[][] = [];
    if (confirmDelete) {
      lines.push('', 'Удалить задачу из бэклога?');
      buttons.push([
        { text: '🗑 Да, удалить', data: `bx:${ref}:delok` },
        { text: 'Отмена', data: `bt:${ref}` },
      ]);
      return { text: lines.join('\n'), buttons };
    }
    if (task.mark === 'open') {
      buttons.push([
        { text: '✅ Готово', data: `bx:${ref}:done` },
        { text: '⛔ В блок', data: `bx:${ref}:block` },
      ]);
      if (position > 0) buttons.push([{ text: '⬆️ Сделать следующей', data: `bx:${ref}:top` }]);
    } else {
      buttons.push([{ text: '↩️ Вернуть в очередь', data: `bx:${ref}:open` }]);
    }
    buttons.push([
      { text: '‹ К списку', data: `bl:${project.id}:${back}` },
      { text: '🗑 Удалить', data: `bx:${ref}:del` },
    ]);
    return { text: lines.join('\n'), buttons };
  }

  public async apply(
    project: ProjectSummary,
    line: number,
    print: string,
    back: string,
    op: TaskOp,
  ): Promise<OutgoingMessage> {
    if (op === 'del') return this.task(project, line, print, back, true);
    let title = '';
    const result = await this.edit(project, segments => {
      const index = segments.findIndex(
        segment =>
          segment.kind === 'task' &&
          segment.task.line === line &&
          fingerprint(segment.task.title) === print,
      );
      const segment = segments[index];
      if (!segment || segment.kind !== 'task') return null;
      title = `«${cut(segment.task.title, 60)}» `;
      if (op === 'delok') return segments.filter((_, position) => position !== index);
      if (op === 'top') {
        const rest = segments.filter((_, position) => position !== index);
        const firstOpen = rest.findIndex(item => item.kind === 'task' && item.task.mark === 'open');
        rest.splice(firstOpen === -1 ? rest.length : firstOpen, 0, segment);
        return rest;
      }
      const mark: BacklogMark = op === 'done' ? 'done' : op === 'block' ? 'blocked' : 'open';
      return segments.map((item, position) =>
        position === index ? { kind: 'task', task: { ...segment.task, mark } } : item,
      );
    });
    if (result !== true) return this.list(project, back, result);
    const done: Record<Exclude<TaskOp, 'del'>, string> = {
      done: `${title}отмечена готовой`,
      open: `${title}вернулась в очередь`,
      block: `${title}в блоке: агент её пропустит`,
      top: `${title}пойдёт следующей`,
      delok: `${title}удалена`,
    };
    return this.list(project, back, done[op]);
  }

  // Новая задача: первая строка — заголовок (теги в начале: [shard] …), остальное — подробности
  public async add(project: ProjectSummary, text: string): Promise<OutgoingMessage> {
    const [head = '', ...rest] = text.trim().split('\n');
    const draft = parseBacklog(`- [ ] ${head.trim()}`)[0];
    if (!draft?.title) return this.list(project, 'o0', 'Пустой заголовок: задача не добавлена');
    const task: BacklogTask = { ...draft, body: rest.join('\n').trim() };
    const result = await this.edit(project, segments => {
      const last = segments.reduce(
        (found, segment, index) => (segment.kind === 'task' ? index : found),
        -1,
      );
      const next = [...segments];
      next.splice(last === -1 ? next.length : last + 1, 0, { kind: 'task', task });
      return next;
    });
    if (result !== true) return this.list(project, 'o0', result);
    const file = await this.router.invoke('files.read', { projectId: project.id, key: 'backlog' });
    const added = file.ok
      ? parseBacklog(file.value.content)
          .filter(item => item.title === task.title)
          .at(-1)
      : undefined;
    if (!added) return this.list(project, 'o0', 'Задача добавлена в конец очереди');
    const message = await this.task(project, added.line, fingerprint(added.title), 'o0');
    return { ...message, text: `${message.text}\n\n✔︎ Добавлена в конец очереди` };
  }

  public addPrompt(project: ProjectSummary): OutgoingMessage {
    return {
      text: [
        `➕ <b>${escapeHtml(project.name)}</b> · новая задача`,
        '',
        'Напиши её одним сообщением. Первая строка — заголовок, дальше — подробности для агента.',
        '<i>Теги можно поставить в начале: [shard] [client] Заголовок</i>',
      ].join('\n'),
      buttons: [[{ text: 'Отмена', data: `bl:${project.id}` }]],
    };
  }

  // true — записано; строка — почему нет
  private async edit(
    project: ProjectSummary,
    change: (segments: BacklogSegment[]) => BacklogSegment[] | null,
  ): Promise<true | string> {
    const file = await this.router.invoke('files.read', { projectId: project.id, key: 'backlog' });
    if (!file.ok) return file.error.message;
    const next = change(segmentBacklog(file.value.content));
    if (!next) return 'Бэклог успел измениться — вот свежий список';
    const written = await this.router.invoke('files.write', {
      projectId: project.id,
      key: 'backlog',
      content: joinBacklog(next),
      baseMtimeMs: file.value.mtimeMs,
    });
    return written.ok ? true : written.error.message;
  }

  private failure(project: ProjectSummary, message: string): OutgoingMessage {
    return {
      text: `🗺 <b>${escapeHtml(project.name)}</b>\nНе удалось прочитать бэклог: ${escapeHtml(message)}`,
      buttons: [[{ text: '‹ Проект', data: `card:${project.id}` }]],
    };
  }
}

function parseView(code: string): View {
  const match = /^([odb])(\d{1,3})$/.exec(code);
  if (!match?.[1] || !match[2]) return { filter: 'o', page: 0 };
  return { filter: match[1] === 'd' ? 'd' : match[1] === 'b' ? 'b' : 'o', page: Number(match[2]) };
}

function filterOf(mark: BacklogMark): Filter {
  if (mark === 'done') return 'd';
  if (mark === 'blocked') return 'b';
  return 'o';
}

function tagsLine(task: BacklogTask): string {
  return task.tags.length > 0 ? `  <code>${escapeHtml(task.tags.join(' '))}</code>` : '';
}

// Короткий отпечаток заголовка для данных кнопки (лимит Telegram — 64 байта)
export function fingerprint(text: string): string {
  let hash = 5381;
  for (let index = 0; index < text.length; index += 1)
    hash = ((hash << 5) + hash + text.charCodeAt(index)) >>> 0;
  return hash.toString(36).slice(0, 4);
}
