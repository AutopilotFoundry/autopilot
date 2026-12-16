import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { Between, In, MoreThan, Not } from 'typeorm';
import { z } from 'zod';

import { itemSearchTexts, matchesQuery } from '@shared/tasks';
import type {
  BacklogItemRecord,
  HumanCheckState,
  SubtaskRecord,
  TaskPlace,
  TaskStatus,
} from '@shared/tasks';

import type {
  BacklogRepositoryPort,
  EditBatch,
  HistoryHit,
  ItemPatch,
  ItemState,
  NewEntry,
  SubtaskPatch,
} from '../../application/ports/backlog-repository.port';

import { BacklogEditOrmEntity } from './backlog-edit-orm.entity';
import { BacklogItemOrmEntity } from './backlog-item-orm.entity';
import { BacklogMapper } from './backlog.mapper';
import { SubtaskOrmEntity } from './subtask-orm.entity';

type Finished = Exclude<TaskStatus, 'open'>;

// Снова открытая задача или подзадача. Слияние ветки и проверка человеком есть только у задачи: открытая, она уходит
// из очереди слияния и с проверки
const REOPENED = { status: 'open' as const, note: null, finishedAt: null, finishedBy: null };
const REOPENED_ITEM = { ...REOPENED, mergeState: null, humanCheck: null };

// Прежние значения пачки правок агента: поля правленых задач (колонки как в базе) и места открытых задач
const editUndoSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      body: z.string(),
      tags: z.string(),
      after: z.string(),
    }),
  ),
  positions: z.array(z.object({ id: z.string(), position: z.number() })),
});

export class BacklogRepository implements BacklogRepositoryPort {
  private readonly items: Repository<BacklogItemOrmEntity>;
  private readonly subtasks: Repository<SubtaskOrmEntity>;

  public constructor(private readonly dataSource: DataSource) {
    this.items = dataSource.getRepository(BacklogItemOrmEntity);
    this.subtasks = dataSource.getRepository(SubtaskOrmEntity);
  }

  public async open(projectId: string): Promise<BacklogItemRecord[]> {
    const rows = await this.items.find({
      where: { projectId, status: 'open' },
      order: { position: 'ASC' },
    });
    return this.withSubtasks(rows);
  }

  public async finished(
    projectId: string,
    status: Finished,
    limit: number,
    offset: number,
    query: string,
  ): Promise<{ items: BacklogItemRecord[]; total: number }> {
    // Поиск идёт по задачам вместе с подзадачами и в коде (кириллица без регистра): страница — после отбора
    if (query.trim()) {
      const all = await this.withSubtasks(
        await this.items.find({ where: { projectId, status }, order: { finishedAt: 'DESC' } }),
      );
      const found = all.filter(item => matchesQuery(query, itemSearchTexts(item)));
      return { items: found.slice(offset, offset + limit), total: found.length };
    }
    const [rows, total] = await this.items.findAndCount({
      where: { projectId, status },
      order: { finishedAt: 'DESC' },
      take: limit,
      skip: offset,
    });
    return { items: await this.withSubtasks(rows), total };
  }

  public async finishedBetween(
    projectId: string,
    status: Finished,
    from: string,
    to: string,
  ): Promise<BacklogItemRecord[]> {
    const rows = await this.items.find({
      where: { projectId, status, finishedAt: Between(from, to) },
      order: { finishedAt: 'ASC' },
    });
    return this.withSubtasks(rows);
  }

  public async get(itemId: string): Promise<BacklogItemRecord | null> {
    const row = await this.items.findOneBy({ id: itemId });
    if (!row) return null;
    return (await this.withSubtasks([row]))[0] ?? null;
  }

  public async getSubtask(subtaskId: string): Promise<SubtaskRecord | null> {
    const row = await this.subtasks.findOneBy({ id: subtaskId });
    return row ? BacklogMapper.subtask(row) : null;
  }

  public countOpen(projectId: string): Promise<number> {
    return this.items.countBy({ projectId, status: 'open' });
  }

  // Поиск по истории без учёта регистра: LIKE в SQLite не понижает кириллицу, поэтому слова сверяются в памяти.
  // Читаются только короткие поля закрытых записей проекта
  public async search(projectId: string, query: string, limit: number): Promise<HistoryHit[]> {
    if (!query.trim()) return [];
    const matches = (...texts: (string | null)[]): boolean => matchesQuery(query, texts);
    const items = await this.items.find({
      where: { projectId, status: Not('open') },
      select: { id: true, title: true, body: true, note: true, status: true, finishedAt: true },
      order: { finishedAt: 'DESC' },
    });
    const subtasks = await this.subtasks.find({
      where: { itemId: In(items.map(item => item.id)), status: Not('open') },
      select: {
        itemId: true,
        title: true,
        body: true,
        note: true,
        status: true,
        finishedAt: true,
      },
    });
    const titles = new Map(items.map(item => [item.id, item.title]));
    const hits: HistoryHit[] = [
      ...items
        .filter(item => matches(item.title, item.body, item.note))
        .map(item => ({
          title: item.title,
          item: null,
          status: item.status,
          note: item.note,
          finishedAt: item.finishedAt,
        })),
      ...subtasks
        .filter(subtask => matches(subtask.title, subtask.body, subtask.note))
        .map(subtask => ({
          title: subtask.title,
          item: titles.get(subtask.itemId) ?? null,
          status: subtask.status,
          note: subtask.note,
          finishedAt: subtask.finishedAt,
        })),
    ];
    return hits
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
      .slice(0, limit);
  }

  public countAll(projectId: string): Promise<number> {
    return this.items.countBy({ projectId });
  }

  public async importAll(
    projectId: string,
    groups: { open: NewEntry[]; done: NewEntry[]; blocked: NewEntry[] },
    now: string,
  ): Promise<number> {
    const entries = [
      ...groups.open.map(entry => ({ entry, status: 'open' as const })),
      ...groups.done.map(entry => ({ entry, status: 'done' as const })),
      ...groups.blocked.map(entry => ({ entry, status: 'blocked' as const })),
    ];
    if (entries.length === 0) return 0;
    await this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(BacklogItemOrmEntity);
      const rows = entries.map(({ entry, status }, index) =>
        repository.create({
          id: randomUUID(),
          projectId,
          title: entry.title,
          body: entry.body,
          tags: JSON.stringify(entry.tags),
          status,
          origin: entry.origin,
          position: index,
          note: null,
          specced: false,
          goal: '',
          requirements: '[]',
          outOfScope: '[]',
          branch: null,
          reviewReturns: 0,
          pmReturns: 0,
          lastReturned: '[]',
          after: '[]',
          mergeState: null,
          bases: '{}',
          reviewed: '{}',
          accepted: '{}',
          createdAt: now,
          finishedAt: status === 'open' ? null : now,
          createdBy: null,
          finishedBy: null,
        }),
      );
      // Порциями: у SQLite предел числа параметров в одном запросе
      for (let start = 0; start < rows.length; start += 200)
        await repository.save(rows.slice(start, start + 200));
    });
    return entries.length;
  }

  public async insertItems(
    projectId: string,
    entries: NewEntry[],
    place: TaskPlace,
    createdBy: string | null,
    now: string,
  ): Promise<BacklogItemRecord[]> {
    if (entries.length === 0) return [];
    return this.dataSource.transaction(async manager => {
      const repository = manager.getRepository(BacklogItemOrmEntity);
      const edge = await repository
        .createQueryBuilder('item')
        .select(place === 'top' ? 'MIN(item.position)' : 'MAX(item.position)', 'edge')
        .where('item.projectId = :projectId', { projectId })
        .getRawOne<{ edge: number | null }>();
      const start =
        edge?.edge === null || edge?.edge === undefined
          ? 0
          : place === 'top'
            ? edge.edge - entries.length
            : edge.edge + 1;
      const created = entries.map((entry, index) => ({
        entry,
        row: repository.create({
          id: entry.id ?? randomUUID(),
          projectId,
          title: entry.title,
          body: entry.body,
          tags: JSON.stringify(entry.tags),
          status: 'open',
          origin: entry.origin,
          position: start + index,
          note: null,
          specced: entry.spec !== undefined,
          goal: entry.spec?.goal ?? '',
          requirements: JSON.stringify(entry.spec?.requirements ?? []),
          outOfScope: JSON.stringify(entry.spec?.outOfScope ?? []),
          branch: null,
          reviewReturns: 0,
          pmReturns: 0,
          lastReturned: '[]',
          after: JSON.stringify(entry.after ?? []),
          mergeState: null,
          bases: '{}',
          reviewed: '{}',
          accepted: '{}',
          createdAt: now,
          finishedAt: null,
          createdBy,
          finishedBy: null,
        }),
      }));
      const rows = created.map(({ row }) => row);
      await repository.save(rows);
      // Подзадачи из требований — в той же транзакции: задача не остаётся с требованиями, но без подзадач
      const subtaskRepository = manager.getRepository(SubtaskOrmEntity);
      const subtaskRows = created.flatMap(({ entry, row }) =>
        (entry.spec?.subtasks ?? []).map((draft, position) =>
          subtaskRepository.create({
            id: randomUUID(),
            itemId: row.id,
            title: draft.title,
            body: draft.body,
            tags: JSON.stringify(draft.tags),
            status: 'open',
            origin: 'pm',
            position,
            note: null,
            createdAt: now,
            finishedAt: null,
            createdBy,
            finishedBy: null,
          }),
        ),
      );
      if (subtaskRows.length > 0) await subtaskRepository.save(subtaskRows);
      return rows.map(row =>
        BacklogMapper.item(
          row,
          subtaskRows.filter(subtask => subtask.itemId === row.id),
        ),
      );
    });
  }

  public async updateItem(itemId: string, patch: ItemPatch): Promise<void> {
    const row = this.itemRow(patch);
    if (Object.keys(row).length === 0) return;
    await this.items.update({ id: itemId }, row);
  }

  public async applyEdits(
    projectId: string,
    batch: EditBatch,
    undoBy: string | null,
    now: string,
  ): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const items = manager.getRepository(BacklogItemOrmEntity);
      if (undoBy !== null) {
        const touched = [...batch.patches.map(entry => entry.itemId), ...batch.remove];
        const [rows, positions] = await Promise.all([
          items.find({
            where: { id: In(touched) },
            select: { id: true, title: true, body: true, tags: true, after: true },
          }),
          batch.moves.length > 0
            ? items.find({
                where: { projectId, status: 'open' },
                select: { id: true, position: true },
              })
            : Promise.resolve([]),
        ]);
        await manager.getRepository(BacklogEditOrmEntity).insert({
          projectId,
          iterationId: undoBy,
          before: JSON.stringify({
            items: rows.map(row => ({
              id: row.id,
              title: row.title,
              body: row.body,
              tags: row.tags,
              after: row.after,
            })),
            positions: positions.map(row => ({ id: row.id, position: row.position })),
          }),
          createdAt: now,
        });
      }
      for (const { itemId, patch } of batch.patches) {
        const row = this.itemRow(patch);
        if (Object.keys(row).length > 0) await items.update({ id: itemId }, row);
      }
      if (batch.remove.length > 0) {
        await manager.getRepository(SubtaskOrmEntity).delete({ itemId: In(batch.remove) });
        await items.delete({ id: In(batch.remove) });
      }
      for (const move of batch.moves)
        await this.reorder(manager, projectId, move.itemId, move.index);
    });
  }

  private itemRow(patch: ItemPatch): Partial<BacklogItemOrmEntity> {
    return {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.tags !== undefined ? { tags: JSON.stringify(patch.tags) } : {}),
      ...(patch.specced !== undefined ? { specced: patch.specced } : {}),
      ...(patch.goal !== undefined ? { goal: patch.goal } : {}),
      ...(patch.requirements !== undefined
        ? { requirements: JSON.stringify(patch.requirements) }
        : {}),
      ...(patch.outOfScope !== undefined ? { outOfScope: JSON.stringify(patch.outOfScope) } : {}),
      ...(patch.branch !== undefined ? { branch: patch.branch } : {}),
      ...(patch.reviewReturns !== undefined ? { reviewReturns: patch.reviewReturns } : {}),
      ...(patch.pmReturns !== undefined ? { pmReturns: patch.pmReturns } : {}),
      ...(patch.lastReturned !== undefined
        ? { lastReturned: JSON.stringify(patch.lastReturned) }
        : {}),
      ...(patch.after !== undefined ? { after: JSON.stringify(patch.after) } : {}),
      ...(patch.merge !== undefined ? { mergeState: patch.merge } : {}),
      ...(patch.check !== undefined ? { humanCheck: patch.check } : {}),
      ...(patch.bases !== undefined ? { bases: JSON.stringify(patch.bases) } : {}),
      ...(patch.reviewed !== undefined ? { reviewed: JSON.stringify(patch.reviewed) } : {}),
      ...(patch.accepted !== undefined ? { accepted: JSON.stringify(patch.accepted) } : {}),
    };
  }

  public async awaitingCheck(projectId: string): Promise<BacklogItemRecord[]> {
    const rows = await this.items.find({
      where: { projectId, status: 'done', humanCheck: 'pending' },
      order: { finishedAt: 'ASC' },
    });
    return this.withSubtasks(rows);
  }

  public async merging(projectId: string): Promise<BacklogItemRecord[]> {
    const rows = await this.items.find({
      where: { projectId, mergeState: In(['pending', 'failed']) },
      order: { finishedAt: 'ASC' },
    });
    return this.withSubtasks(rows);
  }

  public async states(ids: string[]): Promise<Map<string, ItemState>> {
    if (ids.length === 0) return new Map();
    const rows = await this.items.find({
      select: {
        id: true,
        title: true,
        status: true,
        mergeState: true,
        humanCheck: true,
        note: true,
      },
      where: { id: In(ids) },
    });
    return new Map(
      rows.map(row => [
        row.id,
        {
          id: row.id,
          title: row.title,
          status: row.status,
          merge: row.mergeState,
          check: row.humanCheck,
          note: row.note,
        },
      ]),
    );
  }

  public async finishItem(
    itemId: string,
    status: Finished,
    note: string | null,
    by: string | null,
    now: string,
    check: HumanCheckState | null = null,
  ): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager
        .getRepository(BacklogItemOrmEntity)
        .update(
          { id: itemId },
          { status, note, finishedAt: now, finishedBy: by, humanCheck: check },
        );
      await manager
        .getRepository(SubtaskOrmEntity)
        .update({ itemId, status: 'open' }, { status, note, finishedAt: now, finishedBy: by });
    });
  }

  // Задача снова в работе: сделанные подзадачи остаются сделанными, заблокированные открываются заново
  public async reopenItem(itemId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.getRepository(BacklogItemOrmEntity).update({ id: itemId }, REOPENED_ITEM);
      await manager.getRepository(SubtaskOrmEntity).update({ itemId, status: 'blocked' }, REOPENED);
    });
  }

  // Задача заново целиком: открываются она и все её подзадачи, круги приёмки считаются заново
  public async restartItem(itemId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager
        .getRepository(BacklogItemOrmEntity)
        .update(
          { id: itemId },
          { ...REOPENED_ITEM, reviewReturns: 0, pmReturns: 0, lastReturned: '[]' },
        );
      await manager.getRepository(SubtaskOrmEntity).update({ itemId }, REOPENED);
    });
  }

  public async deleteItem(itemId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.getRepository(SubtaskOrmEntity).delete({ itemId });
      await manager.getRepository(BacklogItemOrmEntity).delete({ id: itemId });
    });
  }

  public async moveItem(projectId: string, itemId: string, index: number): Promise<void> {
    await this.dataSource.transaction(manager => this.reorder(manager, projectId, itemId, index));
  }

  private async reorder(
    manager: EntityManager,
    projectId: string,
    itemId: string,
    index: number,
  ): Promise<void> {
    const repository = manager.getRepository(BacklogItemOrmEntity);
    const rows = await repository.find({
      where: { projectId, status: 'open' },
      order: { position: 'ASC' },
      select: { id: true, position: true },
    });
    const moving = rows.find(row => row.id === itemId);
    if (!moving) return;
    const rest = rows.filter(row => row.id !== itemId);
    const target = Math.max(0, Math.min(rest.length, index));
    const ordered = [...rest.slice(0, target), moving, ...rest.slice(target)];
    const base = rows[0]?.position ?? 0;
    for (const [offset, row] of ordered.entries())
      if (row.position !== base + offset)
        await repository.update({ id: row.id }, { position: base + offset });
  }

  public async insertSubtasks(
    itemId: string,
    entries: NewEntry[],
    after: string | null,
    createdBy: string | null,
    now: string,
  ): Promise<SubtaskRecord[]> {
    if (entries.length === 0) return [];
    return this.dataSource.transaction(manager =>
      this.insertSubtasksIn(manager, itemId, entries, after, createdBy, now),
    );
  }

  public async returnItem(
    projectId: string,
    itemId: string,
    entry: NewEntry,
    now: string,
  ): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.getRepository(BacklogItemOrmEntity).update({ id: itemId }, REOPENED_ITEM);
      await this.insertSubtasksIn(manager, itemId, [entry], null, null, now);
      await this.reorder(manager, projectId, itemId, 0);
    });
  }

  private async insertSubtasksIn(
    manager: EntityManager,
    itemId: string,
    entries: NewEntry[],
    after: string | null,
    createdBy: string | null,
    now: string,
  ): Promise<SubtaskRecord[]> {
    const repository = manager.getRepository(SubtaskOrmEntity);
    const start = await this.subtaskSlot(manager, itemId, after, entries.length);
    const rows = entries.map((entry, index) =>
      repository.create({
        id: randomUUID(),
        itemId,
        title: entry.title,
        body: entry.body,
        tags: JSON.stringify(entry.tags),
        status: 'open',
        origin: entry.origin,
        position: start + index,
        note: null,
        createdAt: now,
        finishedAt: null,
        createdBy,
        finishedBy: null,
      }),
    );
    await repository.save(rows);
    return rows.map(row => BacklogMapper.subtask(row));
  }

  public async updateSubtask(subtaskId: string, patch: SubtaskPatch): Promise<void> {
    const row: Partial<SubtaskOrmEntity> = {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.body !== undefined ? { body: patch.body } : {}),
      ...(patch.tags !== undefined ? { tags: JSON.stringify(patch.tags) } : {}),
    };
    if (Object.keys(row).length === 0) return;
    await this.subtasks.update({ id: subtaskId }, row);
  }

  public async finishSubtask(
    subtaskId: string,
    status: Finished,
    note: string | null,
    by: string | null,
    now: string,
  ): Promise<void> {
    await this.subtasks.update(
      { id: subtaskId },
      { status, note, finishedAt: now, finishedBy: by },
    );
  }

  public async reopenSubtask(subtaskId: string): Promise<void> {
    await this.subtasks.update(
      { id: subtaskId },
      { status: 'open', note: null, finishedAt: null, finishedBy: null },
    );
  }

  public async redoSubtask(itemId: string, subtaskId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.getRepository(BacklogItemOrmEntity).update({ id: itemId }, REOPENED_ITEM);
      await manager.getRepository(SubtaskOrmEntity).update({ id: subtaskId }, REOPENED);
    });
  }

  public async deleteSubtask(subtaskId: string): Promise<void> {
    await this.subtasks.delete({ id: subtaskId });
  }

  public async changesBy(
    iterationId: string,
  ): Promise<{ count: number; createdItems: BacklogItemRecord[] }> {
    const [created, finishedItems, createdSubtasks, finishedSubtasks, edits] = await Promise.all([
      this.items.find({ where: { createdBy: iterationId }, order: { position: 'ASC' } }),
      this.items.countBy({ finishedBy: iterationId }),
      this.subtasks.countBy({ createdBy: iterationId }),
      this.subtasks.countBy({ finishedBy: iterationId }),
      this.dataSource.getRepository(BacklogEditOrmEntity).countBy({ iterationId }),
    ]);
    return {
      count: created.length + finishedItems + createdSubtasks + finishedSubtasks + edits,
      createdItems: await this.withSubtasks(created),
    };
  }

  public async revert(iterationId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const items = manager.getRepository(BacklogItemOrmEntity);
      const subtasks = manager.getRepository(SubtaskOrmEntity);
      await this.undoEdits(manager, iterationId);
      const created = await items.find({ where: { createdBy: iterationId }, select: { id: true } });
      if (created.length > 0) {
        const ids = created.map(row => row.id);
        await subtasks.delete({ itemId: In(ids) });
        await items.delete({ id: In(ids) });
      }
      await subtasks.delete({ createdBy: iterationId });
      await items.update({ finishedBy: iterationId }, REOPENED_ITEM);
      await subtasks.update({ finishedBy: iterationId }, REOPENED);
    });
  }

  // Правки агента назад, от последней пачки к первой. Удалённые с тех пор задачи пропускаются
  private async undoEdits(manager: EntityManager, iterationId: string): Promise<void> {
    const edits = manager.getRepository(BacklogEditOrmEntity);
    const items = manager.getRepository(BacklogItemOrmEntity);
    const rows = await edits.find({ where: { iterationId }, order: { id: 'DESC' } });
    for (const row of rows) {
      const before = editUndoSchema.safeParse(JSON.parse(row.before));
      if (!before.success) continue;
      for (const { id, ...fields } of before.data.items) await items.update({ id }, fields);
      for (const { id, position } of before.data.positions)
        await items.update({ id }, { position });
    }
    await edits.delete({ iterationId });
  }

  // Место для новых подзадач: сразу за after (следующие сдвигаются) или в конец задачи
  private async subtaskSlot(
    manager: EntityManager,
    itemId: string,
    after: string | null,
    count: number,
  ): Promise<number> {
    const repository = manager.getRepository(SubtaskOrmEntity);
    const anchor = after ? await repository.findOneBy({ id: after, itemId }) : null;
    if (anchor) {
      await repository.increment(
        { itemId, position: MoreThan(anchor.position) },
        'position',
        count,
      );
      return anchor.position + 1;
    }
    const last = await repository
      .createQueryBuilder('subtask')
      .select('MAX(subtask.position)', 'last')
      .where('subtask.itemId = :itemId', { itemId })
      .getRawOne<{ last: number | null }>();
    return last?.last === null || last?.last === undefined ? 0 : last.last + 1;
  }

  private async withSubtasks(rows: BacklogItemOrmEntity[]): Promise<BacklogItemRecord[]> {
    if (rows.length === 0) return [];
    const subtasks = await this.subtasks.find({
      where: { itemId: In(rows.map(row => row.id)) },
      order: { position: 'ASC' },
    });
    return rows.map(row => BacklogMapper.item(row, subtasks));
  }
}
