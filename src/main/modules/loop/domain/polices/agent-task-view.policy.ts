import type { NewTaskSource } from '@shared/project-config';
import type { BacklogItemRecord, SubtaskRecord } from '@shared/tasks';

// Сколько символов тела задачи агент видит в промпте; полное тело — в `autopilot task show`
const BODY_LIMIT = 1500;
const NOTE_LIMIT = 200;

// Как задача бэклога и команды выглядят для агента: коротко, без лишнего в каждом запросе модели
export class AgentTaskViewPolicy {
  // Текущая работа: задача, её требования, ход подзадач и текущая подзадача целиком
  public work(item: BacklogItemRecord, subtask: SubtaskRecord, full: boolean): string {
    const tags = item.tags.length > 0 ? ` ${item.tags.map(tag => `[${tag}]`).join(' ')}` : '';
    const body = full ? item.body : this.clip(item.body, BODY_LIMIT);
    const lines = [`Задача: ${item.title}${tags}`];
    if (body && item.subtasks.length > 1) lines.push(body);
    if (item.goal) lines.push(`Зачем: ${item.goal}`);
    if (item.requirements.length > 0)
      lines.push(
        `Требования продакт-менеджера (по ним задачу примут, когда закроются все подзадачи):\n${item.requirements
          .map(requirement => `${requirement.id}. ${requirement.text}`)
          .join('\n')}`,
      );
    if (item.outOfScope.length > 0)
      lines.push(`Не входит, не делай: ${item.outOfScope.join('; ')}`);
    if (item.subtasks.length > 1)
      lines.push(
        `Подзадачи:\n${item.subtasks
          .map(entry => `${this.mark(entry, subtask.id)} ${entry.title}`)
          .join('\n')}`,
      );
    const subtaskTags =
      subtask.tags.length > 0 ? ` ${subtask.tags.map(tag => `[${tag}]`).join(' ')}` : '';
    lines.push(
      `Текущая подзадача — делай только её:\n${subtask.title}${subtaskTags}${
        subtask.body ? `\n${full ? subtask.body : this.clip(subtask.body, BODY_LIMIT)}` : ''
      }`,
    );
    return lines.join('\n\n');
  }

  public hits(
    hits: { title: string; item: string | null; status: string; note: string | null }[],
  ): string {
    if (hits.length === 0) return 'Ничего не найдено';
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
    if (author === 'human') return 'Новые задачи в этом проекте ставит человек';
    if (author === 'pm') return 'Новые задачи в этом проекте ставит продакт-менеджер';
    return null;
  }

  public commands(mode: 'work' | 'plan' | 'read', author: NewTaskSource): string {
    const refusal = mode === 'work' ? this.addRefusal(author) : null;
    const lines = ['## Бэклог — команда autopilot task', ''];
    if (mode === 'work')
      lines.push(
        'autopilot task done "что сделано, коротко"  — подзадача готова и закоммичена; обязательно в конце сессии',
        "autopilot task split <<'EOF'               — подзадача больше одной сессии: части встанут сразу за ней,",
        '[{"title":"…","body":"…"}]                    закоммить сделанное и отметь его через done',
        'EOF',
        'autopilot task block "почему"              — без нарушения требований не сделать: задача уйдёт человеку',
      );
    if (mode !== 'read' && refusal === null)
      lines.push(
        "autopilot task add <<'EOF'                 — новая задача в конец бэклога (только по фокусу проекта)",
        '[{"title":"…","body":"…","tags":["ui"]}]',
        'EOF',
      );
    lines.push(
      'autopilot task search "слова"              — сделанное и заблокированное раньше: проверь перед новой работой',
      'autopilot task list                        — открытые задачи коротко',
      'autopilot task show                        — текущая задача целиком',
    );
    if (refusal !== null) lines.push('', `${refusal}: add недоступна.`);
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
