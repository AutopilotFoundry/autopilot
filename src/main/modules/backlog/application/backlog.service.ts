import { randomUUID } from 'node:crypto';

import type { IterationWork } from '@shared/loop';
import { MAX_SLOTS } from '@shared/project-config';
import { AFTER_PREVIOUS, findTaskByRef, SOLO_TAG } from '@shared/tasks';
import type {
  BacklogItemRecord,
  HumanCheckAction,
  SubtaskRecord,
  TaskDraft,
  TaskEdit,
  TaskOrigin,
  TaskPlace,
  TaskStatus,
} from '@shared/tasks';

import { DomainError } from '../../../shared/domain-error';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { BacklogMarkdownPolicy } from '../domain/backlog-markdown.policy';
import type { TaskOrderPolicy } from '../domain/task-order.policy';

import type {
  BacklogRepositoryPort,
  HistoryHit,
  ItemPatch,
  ItemState,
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
    private readonly order: TaskOrderPolicy,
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

  public async outline(projectId: string, limit: number, ids = false): Promise<string> {
    return this.markdown.outline(await this.repository.open(projectId), limit, ids);
  }

  public async add(
    projectId: string,
    drafts: TaskDraft[],
    place: TaskPlace,
    origin: TaskOrigin,
    by: string | null,
    now: string,
  ): Promise<BacklogItemRecord[]> {
    const ids = drafts.map(() => randomUUID());
    const open = drafts.some(draft => (draft.after ?? []).length > 0)
      ? await this.repository.open(projectId)
      : [];
    const items = await this.repository.insertItems(
      projectId,
      drafts.map((draft, index) => ({
        ...draft,
        origin,
        id: ids[index],
        after: (draft.after ?? []).map(ref => resolveAfter(ref, ids[index - 1], open)),
      })),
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
    const open = (draft.after ?? []).length > 0 ? await this.repository.open(projectId) : [];
    const [item] = await this.repository.insertItems(
      projectId,
      [
        {
          ...draft,
          after: (draft.after ?? []).map(ref => resolveAfter(ref, undefined, open)),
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

  // Задача сделана циклом. С проверкой человеком она ждёт его решения: держит задачи «после» неё, пока он не примет
  // или не вернёт её
  public async complete(
    itemId: string,
    note: string | null,
    needsCheck: boolean,
    now: string,
  ): Promise<void> {
    const item = await this.require(itemId);
    await this.repository.finishItem(
      itemId,
      'done',
      note,
      null,
      now,
      needsCheck ? 'pending' : null,
    );
    this.changed(item.projectId);
  }

  public awaitingCheck(projectId: string): Promise<BacklogItemRecord[]> {
    return this.repository.awaitingCheck(projectId);
  }

  // Решение человека по проверке: принять — задача сделана окончательно; вернуть — замечание становится подзадачей,
  // задача снова открыта и первая в бэклоге
  public async resolveCheck(
    itemId: string,
    action: HumanCheckAction,
    comment: string,
    now: string,
  ): Promise<void> {
    const item = await this.require(itemId);
    if (item.status !== 'done' || item.check !== 'pending')
      throw new DomainError('check-missing', t('errors:checkMissing'));
    if (action === 'accept') {
      await this.repository.updateItem(itemId, { check: 'accepted' });
    } else {
      const text = comment.trim();
      if (!text) throw new DomainError('check-comment', t('errors:checkComment'));
      const [title = text, ...rest] = text.split('\n');
      await this.repository.returnItem(
        item.projectId,
        itemId,
        { title: title.slice(0, 300), body: rest.join('\n').trim(), tags: [], origin: 'human' },
        now,
      );
    }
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

  // Открытые задачи, готовые к работе (их предшественницы сделаны и слиты), по порядку бэклога, и сколько ждут
  public async ready(projectId: string): Promise<{ items: BacklogItemRecord[]; waiting: number }> {
    const open = await this.repository.open(projectId);
    const states = await this.states(open);
    const items = open.filter(item => this.order.isReady(item, states));
    return { items, waiting: open.length - items.length };
  }

  // Что держит каждую ждущую задачу: названия предшественниц по id задачи
  public async holders(projectId: string): Promise<Record<string, ItemState[]>> {
    const open = await this.repository.open(projectId);
    const states = await this.states(open);
    return Object.fromEntries(
      open.flatMap(item => {
        const holders = this.order.holders(item, states);
        return holders.length > 0 ? [[item.id, holders]] : [];
      }),
    );
  }

  // Предшественницы задачи по её порядку, с итогом: агент видит, что сделано до него
  public async predecessors(item: BacklogItemRecord): Promise<ItemState[]> {
    const states = await this.repository.states(item.after);
    return item.after.flatMap(id => {
      const state = states.get(id);
      return state ? [state] : [];
    });
  }

  // Снимок задачи для итерации: история показывает слот, метки и предшественниц такими, какими они были на старте.
  // slot — номер слота параллельной работы; очередь слияния (номер за последним слотом) и обычный цикл — null
  public async iterationWork(
    item: BacklogItemRecord,
    subtask: SubtaskRecord | null,
    slot: number | null,
  ): Promise<IterationWork> {
    const predecessors = item.after.length > 0 ? await this.predecessors(item) : [];
    return {
      itemId: item.id,
      itemTitle: item.title,
      subtask: subtask ? { id: subtask.id, title: subtask.title, origin: subtask.origin } : null,
      slot: slot !== null && slot <= MAX_SLOTS ? slot : null,
      tags: item.tags,
      after: predecessors.map(({ id, title, status, merge }) => ({ id, title, status, merge })),
    };
  }

  // Порядок задачи: после каких задач её брать. Ссылки только на задачи того же проекта и без круга
  public async setAfter(itemId: string, after: string[]): Promise<BacklogItemRecord> {
    const item = await this.require(itemId);
    const unique = [...new Set(after)].filter(id => id !== itemId);
    const targets = await Promise.all(unique.map(id => this.repository.get(id)));
    if (targets.some(target => !target || target.projectId !== item.projectId))
      throw new DomainError('task-order', t('errors:taskOrderForeign'));
    const graph = new Map(
      (await this.repository.open(item.projectId)).map(entry => [entry.id, entry.after]),
    );
    if (this.order.closesCycle(itemId, unique, graph))
      throw new DomainError('task-order', t('errors:taskOrderCycle'));
    return this.update(itemId, { after: unique });
  }

  // Пачка правок стоящих задач (обсуждение, планирование). Сначала всё проверяется — ссылки находят открытые задачи,
  // порядок после всех правок без круга, — потом пишется одной транзакцией: неверная пачка не меняет ничего. Поля и
  // порядок, удаления, последними перестановки в порядке пачки. by — итерация агента: её откат вернёт прежнее
  public async edit(
    projectId: string,
    edits: TaskEdit[],
    by: string | null,
    now: string,
  ): Promise<void> {
    const open = await this.repository.open(projectId);
    const resolved = edits.map(edit => ({
      edit,
      item: resolveOpen(edit.id, open),
      after: edit.after?.map(ref => resolveOpen(ref, open).id),
    }));
    const removed = new Set(resolved.flatMap(({ edit, item }) => (edit.remove ? [item.id] : [])));
    const graph = new Map(
      open.flatMap(item => (removed.has(item.id) ? [] : [[item.id, item.after] as const])),
    );
    for (const { item, after } of resolved)
      if (after && !removed.has(item.id)) graph.set(item.id, after);
    for (const { item, after } of resolved) {
      if (!after) continue;
      if (after.some(id => removed.has(id)))
        throw new DomainError('task-order', t('errors:taskOrderRemoved', { title: item.title }));
      if (
        this.order.closesCycle(
          item.id,
          after.filter(id => id !== item.id),
          graph,
        )
      )
        throw new DomainError('task-order', t('errors:taskOrderCycle'));
    }
    const kept = resolved.filter(({ edit }) => !edit.remove);
    await this.repository.applyEdits(
      projectId,
      {
        patches: kept.map(({ edit, item, after }) => ({
          itemId: item.id,
          patch: {
            ...(edit.title !== undefined ? { title: edit.title } : {}),
            ...(edit.body !== undefined ? { body: edit.body } : {}),
            ...(edit.tags !== undefined || edit.solo !== undefined
              ? { tags: this.editedTags(edit.tags ?? item.tags, edit.solo) }
              : {}),
            ...(after ? { after: [...new Set(after)].filter(id => id !== item.id) } : {}),
          },
        })),
        remove: [...removed],
        moves: kept.flatMap(({ edit, item }) =>
          edit.position !== undefined ? [{ itemId: item.id, index: edit.position - 1 }] : [],
        ),
      },
      by,
      now,
    );
    this.changed(projectId);
  }

  // Очередь слияния параллельной работы: сделанные задачи, чьи ветки ждут слияния или не слились
  public merging(projectId: string): Promise<BacklogItemRecord[]> {
    return this.repository.merging(projectId);
  }

  // Коммиты работы без задачи (сверка документации, планирование) при параллельной работе: сделанная задача с веткой
  // встаёт в очередь слияния, как ветка любой задачи. Запись по шагам: прерванная посередине остаётся открытой
  // задачей с веткой, и цикл доведёт её как обычную
  public async addMerge(
    projectId: string,
    title: string,
    branch: string,
    now: string,
  ): Promise<BacklogItemRecord> {
    const [item] = await this.repository.insertItems(
      projectId,
      [{ title, body: '', tags: [], origin: 'agent' }],
      'bottom',
      null,
      now,
    );
    if (!item) throw new DomainError('task-not-created', t('errors:taskNotCreated'));
    await this.repository.updateItem(item.id, { branch, merge: 'pending' });
    await this.repository.finishItem(item.id, 'done', null, null, now);
    this.changed(projectId);
    return this.require(item.id);
  }

  public async firstOpen(projectId: string): Promise<BacklogItemRecord | null> {
    return (await this.ready(projectId)).items[0] ?? null;
  }

  // Над чем работать: первая готовая задача
  public async current(projectId: string, now: string): Promise<CurrentWork | null> {
    const item = (await this.ready(projectId)).items[0];
    return item ? this.workOf(item, now) : null;
  }

  // Работа над задачей: её первая открытая подзадача. Задача без подзадач получает одну — саму себя: агент делает её
  // целиком или делит командой split. Так каждая итерация работает ровно над одной подзадачей
  public async workOf(item: BacklogItemRecord, now: string): Promise<CurrentWork | null> {
    const projectId = item.projectId;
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

  private states(items: BacklogItemRecord[]): Promise<Map<string, ItemState>> {
    return this.repository.states([...new Set(items.flatMap(item => item.after))]);
  }

  private editedTags(tags: string[], solo: boolean | undefined): string[] {
    if (solo === undefined) return tags;
    const rest = tags.filter(tag => tag !== SOLO_TAG);
    return solo ? [...rest, SOLO_TAG] : rest;
  }

  private changed(projectId: string): void {
    this.bus.publish({ type: 'backlog', projectId });
  }
}

// Ссылка на предшественницу из черновика: prev — предыдущая задача того же списка, иначе id, короткий номер или
// точное название открытой задачи. Неизвестная ссылка — ошибка: молча потерянный порядок хуже отказа
function resolveAfter(
  ref: string,
  previous: string | undefined,
  open: BacklogItemRecord[],
): string {
  if (ref === AFTER_PREVIOUS) {
    if (!previous) throw new DomainError('task-order', t('errors:taskOrderNoPrevious'));
    return previous;
  }
  return resolveOpen(ref, open).id;
}

// Открытая задача по ссылке; не найденная — ошибка
function resolveOpen(ref: string, open: BacklogItemRecord[]): BacklogItemRecord {
  const found = findTaskByRef(ref, open);
  if (!found) throw new DomainError('task-order', t('errors:taskOrderUnknown', { ref }));
  return found;
}
