import { z } from 'zod';

import type { BacklogItemRecord, SubtaskRecord } from '@shared/tasks';

import type { BacklogItemOrmEntity } from './backlog-item-orm.entity';
import type { SubtaskOrmEntity } from './subtask-orm.entity';

const stringsSchema = z.array(z.string());
const requirementsSchema = z.array(z.object({ id: z.string(), text: z.string() }));
const headsSchema = z.record(z.string());

// Испорченный JSON в строке базы не роняет бэклог: поле читается пустым
function parseJson<T>(text: string, schema: z.ZodType<T>, empty: T): T {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return empty;
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? parsed.data : empty;
}

export class BacklogMapper {
  public static subtask(row: SubtaskOrmEntity): SubtaskRecord {
    return {
      id: row.id,
      itemId: row.itemId,
      title: row.title,
      body: row.body,
      tags: parseJson(row.tags, stringsSchema, []),
      status: row.status,
      origin: row.origin,
      position: row.position,
      note: row.note,
      createdAt: row.createdAt,
      finishedAt: row.finishedAt,
    };
  }

  public static item(row: BacklogItemOrmEntity, subtasks: SubtaskOrmEntity[]): BacklogItemRecord {
    return {
      id: row.id,
      projectId: row.projectId,
      title: row.title,
      body: row.body,
      tags: parseJson(row.tags, stringsSchema, []),
      status: row.status,
      origin: row.origin,
      position: row.position,
      note: row.note,
      specced: row.specced,
      goal: row.goal,
      requirements: parseJson(row.requirements, requirementsSchema, []),
      outOfScope: parseJson(row.outOfScope, stringsSchema, []),
      branch: row.branch,
      reviewReturns: row.reviewReturns,
      pmReturns: row.pmReturns,
      lastReturned: parseJson(row.lastReturned, stringsSchema, []),
      after: parseJson(row.after, stringsSchema, []),
      merge: row.mergeState,
      check: row.humanCheck,
      bases: parseJson(row.bases, headsSchema, {}),
      reviewed: parseJson(row.reviewed, headsSchema, {}),
      accepted: parseJson(row.accepted, headsSchema, {}),
      createdAt: row.createdAt,
      finishedAt: row.finishedAt,
      subtasks: subtasks
        .filter(subtask => subtask.itemId === row.id)
        .sort((a, b) => a.position - b.position)
        .map(subtask => BacklogMapper.subtask(subtask)),
    };
  }
}
