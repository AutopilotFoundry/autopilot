import type { NewTaskSource, PlanEditMode } from '@shared/project-config';
import type { BacklogItemRecord, ItemHolder, SubtaskRecord } from '@shared/tasks';

import { t } from '../../../../shared/i18n';

// Сколько символов тела задачи агент видит в промпте; полное тело — в `autopilot task show`
const BODY_LIMIT = 1500;
const NOTE_LIMIT = 200;
// Итог предшественницы («аудит → решения»): следующей задаче нужен вывод аудита, но не весь отчёт
const PREDECESSOR_NOTE_LIMIT = 1200;

// Как задача бэклога и команды выглядят для агента: коротко, без лишнего в каждом запросе модели
export class AgentTaskViewPolicy {
  // Текущая работа: задача, её требования, итоги задач, после которых она идёт, ход подзадач и текущая подзадача
  // целиком
  public work(
    item: BacklogItemRecord,
    subtask: SubtaskRecord,
    full: boolean,
    predecessors: ItemHolder[] = [],
  ): string {
    const tags = item.tags.length > 0 ? ` ${item.tags.map(tag => `[${tag}]`).join(' ')}` : '';
    const body = full ? item.body : this.clip(item.body, BODY_LIMIT);
    const lines = [t('agent:taskView.task', { title: `${item.title}${tags}` })];
    if (body && item.subtasks.length > 1) lines.push(body);
    if (item.goal) lines.push(t('agent:taskView.goal', { goal: item.goal }));
    if (item.requirements.length > 0)
      lines.push(
        t('agent:taskView.requirements', {
          list: item.requirements
            .map(requirement => `${requirement.id}. ${requirement.text}`)
            .join('\n'),
        }),
      );
    if (item.outOfScope.length > 0)
      lines.push(t('agent:taskView.outOfScope', { list: item.outOfScope.join('; ') }));
    if (predecessors.length > 0)
      lines.push(
        t('agent:taskView.after', {
          list: predecessors
            .map(
              entry =>
                `- ${entry.title}${entry.note ? ` — ${this.clip(entry.note, PREDECESSOR_NOTE_LIMIT)}` : ''}`,
            )
            .join('\n'),
        }),
      );
    if (item.subtasks.length > 1)
      lines.push(
        t('agent:taskView.subtasks', {
          list: item.subtasks
            .map(entry => `${this.mark(entry, subtask.id)} ${entry.title}`)
            .join('\n'),
        }),
      );
    const subtaskTags =
      subtask.tags.length > 0 ? ` ${subtask.tags.map(tag => `[${tag}]`).join(' ')}` : '';
    lines.push(
      t('agent:taskView.current', {
        title: `${subtask.title}${subtaskTags}${
          subtask.body ? `\n${full ? subtask.body : this.clip(subtask.body, BODY_LIMIT)}` : ''
        }`,
      }),
    );
    return lines.join('\n\n');
  }

  public hits(
    hits: { title: string; item: string | null; status: string; note: string | null }[],
  ): string {
    if (hits.length === 0) return t('agent:taskView.nothing');
    return hits
      .map(
        hit =>
          `- [${hit.status === 'done' ? 'x' : '!'}] ${hit.item ? `${hit.item} › ` : ''}${hit.title}${
            hit.note ? ` — ${this.clip(hit.note, NOTE_LIMIT)}` : ''
          }`,
      )
      .join('\n');
  }

  // Команды бэклога для промпта. work — сессия над подзадачей; plan — планирование; read — только смотреть
  // Почему сессия над подзадачей не может заводить задачи; null — может
  public addRefusal(author: NewTaskSource): string | null {
    if (author === 'human') return t('agent:taskView.refusalHuman');
    if (author === 'pm') return t('agent:taskView.refusalPm');
    return null;
  }

  public commands(
    mode: 'work' | 'plan' | 'read',
    author: NewTaskSource,
    edits: PlanEditMode,
  ): string {
    const refusal = mode === 'work' ? this.addRefusal(author) : null;
    const lines = [t('agent:taskView.heading'), ''];
    if (mode === 'work')
      lines.push(
        t('agent:taskView.done'),
        t('agent:taskView.split'),
        t('agent:taskView.splitTail'),
        'EOF',
        t('agent:taskView.block'),
      );
    if (mode !== 'read' && refusal === null)
      lines.push(
        t('agent:taskView.add'),
        '[{"title":"…","body":"…","tags":["ui"]},{"title":"…","after":["prev"]}]',
        'EOF',
        t('agent:taskView.addAfter'),
      );
    if (mode === 'plan' && edits !== 'none')
      lines.push(
        t('agent:taskView.edit'),
        edits === 'all'
          ? '[{"id":"#a1b2c3d4","after":["#e5f6a7b8"],"solo":true,"position":1,"title":"…","body":"…","tags":["ui"]}]'
          : '[{"id":"#a1b2c3d4","after":["#e5f6a7b8"],"solo":true,"position":1}]',
        'EOF',
        edits === 'all' ? t('agent:taskView.editAll') : t('agent:taskView.editOrder'),
      );
    lines.push(t('agent:taskView.search'), t('agent:taskView.list'), t('agent:taskView.show'));
    if (refusal !== null) lines.push('', t('agent:taskView.refused', { refusal }));
    return lines.join('\n');
  }

  private mark(entry: SubtaskRecord, current: string): string {
    if (entry.id === current) return '→';
    if (entry.status === 'done') return '✓';
    if (entry.status === 'blocked') return '✗';
    return '·';
  }

  private clip(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }
}
