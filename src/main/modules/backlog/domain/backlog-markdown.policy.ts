import { parseBacklog } from '@shared/backlog';
import { shortTaskId } from '@shared/tasks';
import type { BacklogItemRecord, TaskDraft } from '@shared/tasks';

import { t } from '../../../shared/i18n';

// Markdown там, где задачи пишет человек или модель текстом (мастер проекта, обсуждение, перенос старых файлов),
// и где бэклог показывается модели коротким текстом. Хранится бэклог в базе
export class BacklogMarkdownPolicy {
  // Строки «- [ ] …», «- [x] …», «- [!] …» с отступленным телом; метки [ui] — в начале названия
  public drafts(markdown: string): { open: TaskDraft[]; done: TaskDraft[]; blocked: TaskDraft[] } {
    const tasks = parseBacklog(markdown);
    const draft = (task: (typeof tasks)[number]): TaskDraft => ({
      title: task.title.slice(0, 500),
      body: task.body.slice(0, 8000),
      tags: task.tags.filter(tag => /^[\w-]{1,40}$/.test(tag)).slice(0, 10),
    });
    return {
      open: tasks.filter(task => task.mark === 'open' && task.title).map(draft),
      done: tasks.filter(task => task.mark === 'done' && task.title).map(draft),
      blocked: tasks.filter(task => task.mark === 'blocked' && task.title).map(draft),
    };
  }

  // Открытые задачи коротко: название, метки и ход подзадач, без тел. limit — сколько задач показать
  // С ids строка начинается коротким номером задачи и называет предшественниц (← #номер): по ним обсуждение
  // предлагает правки стоящих задач
  public outline(items: BacklogItemRecord[], limit: number, ids = false): string {
    if (items.length === 0) return t('journal:backlogOutline.empty');
    const lines = items.slice(0, limit).map(item => {
      const done = item.subtasks.filter(subtask => subtask.status === 'done').length;
      const progress = item.subtasks.length > 0 ? ` (${done}/${item.subtasks.length})` : '';
      const id = ids ? `#${shortTaskId(item.id)} ` : '';
      const after =
        ids && item.after.length > 0
          ? ` ← ${item.after.map(ref => `#${shortTaskId(ref)}`).join(', ')}`
          : '';
      return `- ${id}${item.tags.map(tag => `[${tag}] `).join('')}${item.title}${progress}${after}`;
    });
    const rest = items.length - limit;
    return rest > 0
      ? `${lines.join('\n')}${t('journal:backlogOutline.more', { count: rest })}`
      : lines.join('\n');
  }
}
