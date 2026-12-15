import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import { Between, In, MoreThan, Not } from 'typeorm';

import { itemSearchTexts, matchesQuery } from '@shared/tasks';
import type { BacklogItemRecord, SubtaskRecord, TaskPlace, TaskStatus } from '@shared/tasks';

import type {
  BacklogRepositoryPort,
  HistoryHit,
  ItemPatch,
  NewEntry,
  SubtaskPatch,
} from '../../application/ports/backlog-repository.port';

import { BacklogItemOrmEntity } from './backlog-item-orm.entity';
import { BacklogMapper } from './backlog.mapper';
import { SubtaskOrmEntity } from './subtask-orm.entity';

type Finished = Exclude<TaskStatus, 'open'>;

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
          id: randomUUID(),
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
    const row: Partial<BacklogItemOrmEntity> = {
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
      ...(patch.bases !== undefined ? { bases: JSON.stringify(patch.bases) } : {}),
      ...(patch.reviewed !== undefined ? { reviewed: JSON.stringify(patch.reviewed) } : {}),
      ...(patch.accepted !== undefined ? { accepted: JSON.stringify(patch.accepted) } : {}),
    };
    if (Object.keys(row).length === 0) return;
    await this.items.update({ id: itemId }, row);
  }

  public async finishItem(
    itemId: string,
    status: Finished,
    note: string | null,
    by: string | null,
    now: string,
  ): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager
        .getRepository(BacklogItemOrmEntity)
        .update({ id: itemId }, { status, note, finishedAt: now, finishedBy: by });
      await manager
        .getRepository(SubtaskOrmEntity)
        .update({ itemId, status: 'open' }, { status, note, finishedAt: now, finishedBy: by });
    });
  }

  // Задача снова в работе: сделанные подзадачи остаются сделанными, заблокированные открываются заново
  public async reopenItem(itemId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const reopened = { status: 'open' as const, note: null, finishedAt: null, finishedBy: null };
      await manager.getRepository(BacklogItemOrmEntity).update({ id: itemId }, reopened);
      await manager.getRepository(SubtaskOrmEntity).update({ itemId, status: 'blocked' }, reopened);
    });
  }

  // Задача заново целиком: открываются она и все её подзадачи, круги приёмки считаются заново
  public async restartItem(itemId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const reopened = { status: 'open' as const, note: null, finishedAt: null, finishedBy: null };
      await manager
        .getRepository(BacklogItemOrmEntity)
        .update(
          { id: itemId },
          { ...reopened, reviewReturns: 0, pmReturns: 0, lastReturned: '[]' },
        );
      await manager.getRepository(SubtaskOrmEntity).update({ itemId }, reopened);
    });
  }

  public async deleteItem(itemId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.getRepository(SubtaskOrmEntity).delete({ itemId });
      await manager.getRepository(BacklogItemOrmEntity).delete({ id: itemId });
    });
  }

  public async moveItem(projectId: string, itemId: string, index: number): Promise<void> {
    await this.dataSource.transaction(async manager => {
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
    });
  }

  public async insertSubtasks(
    itemId: string,
    entries: NewEntry[],
    after: string | null,
    createdBy: string | null,
    now: string,
  ): Promise<SubtaskRecord[]> {
    if (entries.length === 0) return [];
    return this.dataSource.transaction(async manager => {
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
    });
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
      const reopened = { status: 'open' as const, note: null, finishedAt: null, finishedBy: null };
      await manager.getRepository(BacklogItemOrmEntity).update({ id: itemId }, reopened);
      await manager.getRepository(SubtaskOrmEntity).update({ id: subtaskId }, reopened);
    });
  }

  public async deleteSubtask(subtaskId: string): Promise<void> {
    await this.subtasks.delete({ id: subtaskId });
  }

  public async changesBy(
    iterationId: string,
  ): Promise<{ count: number; createdItems: BacklogItemRecord[] }> {
    const [created, finishedItems, createdSubtasks, finishedSubtasks] = await Promise.all([
      this.items.find({ where: { createdBy: iterationId }, order: { position: 'ASC' } }),
      this.items.countBy({ finishedBy: iterationId }),
      this.subtasks.countBy({ createdBy: iterationId }),
      this.subtasks.countBy({ finishedBy: iterationId }),
    ]);
    return {
      count: created.length + finishedItems + createdSubtasks + finishedSubtasks,
      createdItems: await this.withSubtasks(created),
    };
  }

  public async revert(iterationId: string): Promise<void> {
    await this.dataSource.transaction(async manager => {
      const items = manager.getRepository(BacklogItemOrmEntity);
      const subtasks = manager.getRepository(SubtaskOrmEntity);
      const created = await items.find({ where: { createdBy: iterationId }, select: { id: true } });
      if (created.length > 0) {
        const ids = created.map(row => row.id);
        await subtasks.delete({ itemId: In(ids) });
        await items.delete({ id: In(ids) });
      }
      await subtasks.delete({ createdBy: iterationId });
      const reopened = { status: 'open' as const, note: null, finishedAt: null, finishedBy: null };
      await items.update({ finishedBy: iterationId }, reopened);
      await subtasks.update({ finishedBy: iterationId }, reopened);
    });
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
