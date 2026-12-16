import type {
  BacklogItemRecord,
  SubtaskRecord,
  TaskDraft,
  TaskOrigin,
  TaskPlace,
  TaskStatus,
} from '@shared/tasks';

import { DomainError } from '../../../shared/domain-error';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { BacklogMarkdownPolicy } from '../domain/backlog-markdown.policy';

import type {
  BacklogRepositoryPort,
  HistoryHit,
  ItemPatch,
  SubtaskPatch,
} from './ports/backlog-repository.port';

type Finished = Exclude<TaskStatus, 'open'>;

// Задача, над которой идёт работа: первая открытая и её первая открытая подзадача.
// subtask null — все подзадачи закрыты, задача ждёт приёмки
export interface CurrentWork {
  item: BacklogItemRecord;
  subtask: SubtaskRecord | null;
}

// Бэклог проекта в базе. Любое изменение публикует событие 'backlog': окно, Telegram и снимки перечитывают его.
// by — итерация агента, чей откат отменит изменение; у человека и самого цикла — null
export class BacklogService {
  public constructor(
    private readonly repository: BacklogRepositoryPort,
    private readonly markdown: BacklogMarkdownPolicy,
    private readonly bus: EventBus,
  ) {}

  public open(projectId: string): Promise<BacklogItemRecord[]> {
    return this.repository.open(projectId);
  }

  public finished(
    projectId: string,
    status: Finished,
    limit: number,
    offset: number,
    query = '',
  ): Promise<{ items: BacklogItemRecord[]; total: number }> {
    return this.repository.finished(projectId, status, limit, offset, query);
  }

  public finishedBetween(
    projectId: string,
    status: Finished,
    from: string,
    to: string,
  ): Promise<BacklogItemRecord[]> {
    return this.repository.finishedBetween(projectId, status, from, to);
  }

  public get(itemId: string): Promise<BacklogItemRecord | null> {
    return this.repository.get(itemId);
  }

  public subtask(subtaskId: string): Promise<SubtaskRecord | null> {
    return this.repository.getSubtask(subtaskId);
  }

  public countOpen(projectId: string): Promise<number> {
    return this.repository.countOpen(projectId);
  }

  public search(projectId: string, query: string, limit: number): Promise<HistoryHit[]> {
    return this.repository.search(projectId, query, limit);
  }

  public async outline(projectId: string, limit: number): Promise<string> {
    return this.markdown.outline(await this.repository.open(projectId), limit);
  }

  public async add(
    projectId: string,
    drafts: TaskDraft[],
    place: TaskPlace,
    origin: TaskOrigin,
    by: string | null,
    now: string,
  ): Promise<BacklogItemRecord[]> {
    const items = await this.repository.insertItems(
      projectId,
      drafts.map(draft => ({ ...draft, origin })),
      place,
      by,
      now,
    );
    if (items.length > 0) this.changed(projectId);
    return items;
  }

  // Задача сразу с требованиями (ТЗ из обсуждения): задача, требования и подзадачи пишутся одной транзакцией
  public async addSpecced(
    projectId: string,
    draft: TaskDraft,
    spec: { goal: string; requirements: string[]; outOfScope: string[]; subtasks: TaskDraft[] },
    place: TaskPlace,
    now: string,
  ): Promise<BacklogItemRecord> {
    const [item] = await this.repository.insertItems(
      projectId,
      [
        {
          ...draft,
          origin: 'human',
          spec: {
            goal: spec.goal,
            requirements: spec.requirements.map((text, index) => ({ id: `R${index + 1}`, text })),
            outOfScope: spec.outOfScope,
            subtasks: spec.subtasks,
          },
        },
      ],
      place,
      null,
      now,
    );
    if (!item) throw new DomainError('task-not-created', t('errors:taskNotCreated'));
    this.changed(projectId);
    return item;
  }

  // Задачи текстом markdown (мастер проекта, обсуждение, перенос): открытые встают в бэклог по месту place,
  // сделанные и заблокированные уходят сразу в историю
  public async importMarkdown(
    projectId: string,
    markdown: string,
    place: TaskPlace,
    origin: TaskOrigin,
    now: string,
  ): Promise<number> {
    const { open, done, blocked } = this.markdown.drafts(markdown);
    await this.repository.insertItems(
      projectId,
      open.map(draft => ({ ...draft, origin })),
      place,
      null,
      now,
    );
    const history = await this.repository.importAll(
      projectId,
      {
        open: [],
        done: done.map(draft => ({ ...draft, origin })),
        blocked: blocked.map(draft => ({ ...draft, origin })),
      },
      now,
    );
    const total = open.length + history;
    if (total > 0) this.changed(projectId);
    return total;
  }

  // Перенос файлов старого бэклога (backlog.md, done.md, blocked.md) в базу, только в пустой бэклог проекта.
  // false — у проекта уже есть задачи в базе, файлы не переносятся
  public async importFiles(
    projectId: string,
    files: { backlog: string; done: string; blocked: string },
    now: string,
  ): Promise<boolean> {
    if ((await this.repository.countAll(projectId)) > 0) return false;
    const pick = (markdown: string, key: 'open' | 'done' | 'blocked') =>
      this.markdown.drafts(markdown)[key].map(draft => ({ ...draft, origin: 'import' as const }));
    const total = await this.repository.importAll(
      projectId,
      {
        open: pick(files.backlog, 'open'),
        done: [...pick(files.backlog, 'done'), ...pick(files.done, 'done')],
        blocked: [...pick(files.backlog, 'blocked'), ...pick(files.blocked, 'blocked')],
      },
      now,
    );
    if (total > 0) this.changed(projectId);
    return true;
  }

  public async update(itemId: string, patch: ItemPatch): Promise<BacklogItemRecord> {
    const item = await this.require(itemId);
    await this.repository.updateItem(itemId, patch);
    this.changed(item.projectId);
    return this.require(itemId);
  }

  public async remove(itemId: string): Promise<void> {
    const item = await this.require(itemId);
    await this.repository.deleteItem(itemId);
    this.changed(item.projectId);
  }

  public async move(itemId: string, index: number): Promise<void> {
    const item = await this.require(itemId);
    if (item.status !== 'open') throw new DomainError('task-closed', t('errors:taskReorderClosed'));
    await this.repository.moveItem(item.projectId, itemId, index);
    this.changed(item.projectId);
  }

  public async finish(
    itemId: string,
    status: Finished,
    note: string | null,
    by: string | null,
    now: string,
  ): Promise<void> {
    const item = await this.require(itemId);
    await this.repository.finishItem(itemId, status, note, by, now);
    this.changed(item.projectId);
  }

  // Заблокированная или сделанная задача снова в работе: в конце очереди, её закрытые подзадачи остаются как были
  public async reopen(itemId: string): Promise<void> {
    const item = await this.require(itemId);
    if (item.status === 'open') return;
    await this.repository.reopenItem(itemId);
    await this.repository.moveItem(item.projectId, itemId, Number.MAX_SAFE_INTEGER);
    this.changed(item.projectId);
  }

  // Переоткрыть задачу целиком: она и все подзадачи снова открыты, задача — в конец бэклога
  public async restart(itemId: string): Promise<void> {
    const item = await this.require(itemId);
    await this.repository.restartItem(itemId);
    if (item.status !== 'open')
      await this.repository.moveItem(item.projectId, itemId, Number.MAX_SAFE_INTEGER);
    this.changed(item.projectId);
  }

  // Переделать одну подзадачу: она снова открыта, а закрытая задача возвращается в конец бэклога, и цикл делает
  // только эту подзадачу, а затем снова принимает задачу
  public async redoSubtask(subtaskId: string): Promise<void> {
    const { item } = await this.requireSubtask(subtaskId);
    await this.repository.redoSubtask(item.id, subtaskId);
    if (item.status !== 'open')
      await this.repository.moveItem(item.projectId, item.id, Number.MAX_SAFE_INTEGER);
    this.changed(item.projectId);
  }

  // Требования продакт-менеджера забываются: перед следующей подзадачей он напишет их заново
  public async resetSpec(itemId: string): Promise<void> {
    await this.update(itemId, {
      specced: false,
      goal: '',
      requirements: [],
      outOfScope: [],
      reviewReturns: 0,
      pmReturns: 0,
      lastReturned: [],
      bases: {},
      reviewed: {},
      accepted: {},
    });
  }

  public async addSubtasks(
    itemId: string,
    drafts: TaskDraft[],
    after: string | null,
    origin: TaskOrigin,
    by: string | null,
    now: string,
  ): Promise<SubtaskRecord[]> {
    const item = await this.require(itemId);
    if (item.status !== 'open')
      throw new DomainError('task-closed', t('errors:taskClosedSubtasks'));
    const subtasks = await this.repository.insertSubtasks(
      itemId,
      drafts.map(draft => ({ ...draft, origin })),
      after,
      by,
      now,
    );
    if (subtasks.length > 0) this.changed(item.projectId);
    return subtasks;
  }

  public async updateSubtask(subtaskId: string, patch: SubtaskPatch): Promise<void> {
    const { item } = await this.requireSubtask(subtaskId);
    await this.repository.updateSubtask(subtaskId, patch);
    this.changed(item.projectId);
  }

  public async setSubtaskStatus(
    subtaskId: string,
    status: TaskStatus,
    note: string | null,
    by: string | null,
    now: string,
  ): Promise<void> {
    const { item } = await this.requireSubtask(subtaskId);
    if (status === 'open') await this.repository.reopenSubtask(subtaskId);
    else await this.repository.finishSubtask(subtaskId, status, note, by, now);
    this.changed(item.projectId);
  }

  public async removeSubtask(subtaskId: string): Promise<void> {
    const { item } = await this.requireSubtask(subtaskId);
    await this.repository.deleteSubtask(subtaskId);
    this.changed(item.projectId);
  }

  public async firstOpen(projectId: string): Promise<BacklogItemRecord | null> {
    return (await this.repository.open(projectId))[0] ?? null;
  }

  // Над чем работать: первая открытая задача. Задача без подзадач получает одну — саму себя: агент делает её целиком
  // или делит командой split. Так каждая итерация работает ровно над одной подзадачей
  public async current(projectId: string, now: string): Promise<CurrentWork | null> {
    const item = (await this.repository.open(projectId))[0];
    if (!item) return null;
    const open = item.subtasks.find(subtask => subtask.status === 'open');
    if (open) return { item, subtask: open };
    if (item.subtasks.length > 0) return { item, subtask: null };
    const [subtask] = await this.repository.insertSubtasks(
      item.id,
      [{ title: item.title, body: item.body, tags: item.tags, origin: item.origin }],
      null,
      null,
      now,
    );
    this.changed(projectId);
    return subtask ? { item: { ...item, subtasks: [subtask] }, subtask } : null;
  }

  public changesBy(
    iterationId: string,
  ): Promise<{ count: number; createdItems: BacklogItemRecord[] }> {
    return this.repository.changesBy(iterationId);
  }

  // Откат итерации отменяет то, что агент сделал с бэклогом; правки человека за это время остаются
  public async revert(projectId: string, iterationId: string): Promise<void> {
    await this.repository.revert(iterationId);
    this.changed(projectId);
  }

  public async require(itemId: string): Promise<BacklogItemRecord> {
    const item = await this.repository.get(itemId);
    if (!item) throw new DomainError('task-missing', t('errors:taskMissing'));
    return item;
  }

  private async requireSubtask(
    subtaskId: string,
  ): Promise<{ item: BacklogItemRecord; subtask: SubtaskRecord }> {
    const subtask = await this.repository.getSubtask(subtaskId);
    if (!subtask) throw new DomainError('task-missing', t('errors:subtaskMissing'));
    return { item: await this.require(subtask.itemId), subtask };
  }

  private changed(projectId: string): void {
    this.bus.publish({ type: 'backlog', projectId });
  }
}
