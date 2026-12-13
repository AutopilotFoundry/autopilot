// Разбор backlog.md общий для главного процесса и интерфейса: строка "- [ ] …" — задача, отступ — её продолжение

export type BacklogMark = 'open' | 'done' | 'blocked';

export interface BacklogTask {
  // Индекс первой строки задачи в файле
  line: number;
  mark: BacklogMark;
  title: string;
  body: string;
  tags: string[];
}

const TASK_LINE = /^- \[( |x|!)\] ?(.*)$/;
const TAG = /^\[([\w-]+)\]\s*/;

function markOf(symbol: string): BacklogMark {
  if (symbol === 'x') return 'done';
  if (symbol === '!') return 'blocked';
  return 'open';
}

export function markSymbol(mark: BacklogMark): string {
  if (mark === 'done') return 'x';
  if (mark === 'blocked') return '!';
  return ' ';
}

function splitTags(text: string): { tags: string[]; rest: string } {
  const tags: string[] = [];
  let rest = text;
  let match = TAG.exec(rest);
  while (match?.[1]) {
    tags.push(match[1]);
    rest = rest.slice(match[0].length);
    match = TAG.exec(rest);
  }
  return { tags, rest };
}

export function parseBacklog(markdown: string): BacklogTask[] {
  const lines = markdown.split('\n');
  const tasks: BacklogTask[] = [];
  let current: BacklogTask | null = null;
  lines.forEach((line, index) => {
    const match = TASK_LINE.exec(line);
    if (match) {
      const { tags, rest } = splitTags(match[2] ?? '');
      current = { line: index, mark: markOf(match[1] ?? ' '), title: rest.trim(), body: '', tags };
      tasks.push(current);
      return;
    }
    // Продолжение задачи — строки с отступом; любая другая строка завершает её
    if (current && /^\s+\S/.test(line)) {
      current.body = current.body ? `${current.body}\n${line.trim()}` : line.trim();
      return;
    }
    current = null;
  });
  return tasks;
}

export function firstOpenTask(markdown: string): BacklogTask | null {
  return parseBacklog(markdown).find((task) => task.mark === 'open') ?? null;
}

export function formatTask(task: Pick<BacklogTask, 'mark' | 'title' | 'body' | 'tags'>): string {
  const tags = task.tags.map((tag) => `[${tag}] `).join('');
  const head = `- [${markSymbol(task.mark)}] ${tags}${task.title.trim()}`;
  const body = task.body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => `  ${line}`);
  return [head, ...body].join('\n');
}

// Заголовок и вступление файла (всё до первой задачи) сохраняются при перезаписи списка
export function serializeBacklog(preamble: string, tasks: BacklogTask[]): string {
  const head = preamble.replace(/\s+$/, '');
  const list = tasks.map(formatTask).join('\n');
  return `${head ? `${head}\n\n` : ''}${list}\n`;
}

export function backlogPreamble(markdown: string): string {
  const lines = markdown.split('\n');
  const first = lines.findIndex((line) => TASK_LINE.test(line));
  return (first === -1 ? lines : lines.slice(0, first)).join('\n');
}

// Файл как цепочка кусков: задачи и всё остальное (заголовки, заметки). Правки задач не трогают остальное
export type BacklogSegment = { kind: 'task'; task: BacklogTask } | { kind: 'text'; text: string };

export function segmentBacklog(markdown: string): BacklogSegment[] {
  const lines = markdown.replace(/\n+$/, '').split('\n');
  const tasks = parseBacklog(markdown);
  const segments: BacklogSegment[] = [];
  let index = 0;
  let pending: string[] = [];
  const flush = (): void => {
    if (pending.length > 0) segments.push({ kind: 'text', text: pending.join('\n') });
    pending = [];
  };
  for (const task of tasks) {
    while (index < task.line) pending.push(lines[index++] ?? '');
    flush();
    segments.push({ kind: 'task', task });
    index = task.line + 1 + (task.body ? task.body.split('\n').length : 0);
  }
  while (index < lines.length) pending.push(lines[index++] ?? '');
  flush();
  return segments;
}

export function joinBacklog(segments: BacklogSegment[]): string {
  return `${segments.map((segment) => (segment.kind === 'task' ? formatTask(segment.task) : segment.text)).join('\n')}\n`;
}
