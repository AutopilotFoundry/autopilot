import { z } from 'zod';

import { iterationUsageSchema, iterationWorkSchema, REVIEW_DECISIONS } from '@shared/loop';
import type { IterationRecord, IterationReview, IterationUsage, IterationWork } from '@shared/loop';

import { Iteration } from '../../domain/iteration.entity';
import type { FileMarks } from '../../domain/iteration.entity';

import { IterationOrmEntity } from './iteration-orm.entity';

const commitsSchema = z.array(z.object({ repo: z.string(), sha: z.string(), subject: z.string() }));
const reviewSchema = z.object({
  decision: z.enum(REVIEW_DECISIONS),
  comment: z.string().nullable(),
  at: z.string(),
});
const marksSchema = z
  .object({ decisions: z.number(), analysis: z.number(), blocked: z.number() })
  .partial();

export class IterationMapper {
  public static toRecord(row: IterationOrmEntity): IterationRecord {
    return {
      id: row.id,
      projectId: row.projectId,
      number: row.number,
      kind: row.kind,
      task: row.task,
      work: IterationMapper.work(row.work),
      model: row.model,
      effort: row.effort,
      branch: row.branch,
      startedAt: row.startedAt,
      finishedAt: row.finishedAt,
      outcome: row.outcome,
      fixAttempts: row.fixAttempts,
      commits: commitsSchema.parse(JSON.parse(row.commits)),
      reason: row.reason,
      failedBranch: row.failedBranch,
      costUsd: row.costUsd,
      turns: row.turns,
      usage: IterationMapper.usage(row.usage),
      review: IterationMapper.review(row.review),
      agent: row.agent,
    };
  }

  private static usage(raw: string | null): IterationUsage | null {
    if (!raw) return null;
    const parsed = iterationUsageSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }

  private static work(raw: string | null): IterationWork | null {
    if (!raw) return null;
    const parsed = iterationWorkSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }

  private static review(raw: string | null): IterationReview | null {
    if (!raw) return null;
    const parsed = reviewSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  }

  public static toDomain(row: IterationOrmEntity): Iteration {
    return Iteration.restore(
      IterationMapper.toRecord(row),
      row.agentPid,
      IterationMapper.marks(row),
    );
  }

  public static marks(row: IterationOrmEntity): FileMarks | null {
    if (!row.fileMarks) return null;
    const parsed = marksSchema.safeParse(JSON.parse(row.fileMarks));
    return parsed.success ? parsed.data : null;
  }

  public static toPersistence(
    record: IterationRecord,
    agentPid: number | null,
    marks: FileMarks | null = null,
  ): IterationOrmEntity {
    const row = new IterationOrmEntity();
    row.id = record.id;
    row.projectId = record.projectId;
    row.number = record.number;
    row.kind = record.kind;
    row.task = record.task;
    row.work = record.work ? JSON.stringify(record.work) : null;
    row.model = record.model;
    row.effort = record.effort;
    row.branch = record.branch;
    row.startedAt = record.startedAt;
    row.finishedAt = record.finishedAt;
    row.outcome = record.outcome;
    row.fixAttempts = record.fixAttempts;
    row.commits = JSON.stringify(record.commits);
    row.reason = record.reason;
    row.failedBranch = record.failedBranch;
    row.costUsd = record.costUsd;
    row.turns = record.turns;
    row.usage = record.usage ? JSON.stringify(record.usage) : null;
    row.review = record.review ? JSON.stringify(record.review) : null;
    row.agent = record.agent;
    row.agentPid = agentPid;
    row.fileMarks = marks ? JSON.stringify(marks) : null;
    return row;
  }
}
