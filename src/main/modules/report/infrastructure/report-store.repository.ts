import type { DataSource, Repository } from 'typeorm';

import type { ReportSummary } from '@shared/report';

import type { ReportStorePort } from '../application/ports/report-store.port';

import { ReportMarkOrmEntity, ReportSummaryOrmEntity } from './report-orm.entities';

export class ReportStoreRepository implements ReportStorePort {
  private readonly marks: Repository<ReportMarkOrmEntity>;
  private readonly summaries: Repository<ReportSummaryOrmEntity>;

  public constructor(dataSource: DataSource) {
    this.marks = dataSource.getRepository(ReportMarkOrmEntity);
    this.summaries = dataSource.getRepository(ReportSummaryOrmEntity);
  }

  public async seenTo(projectId: string): Promise<string | null> {
    return (await this.marks.findOneBy({ projectId }))?.seenTo ?? null;
  }

  public async markSeen(projectId: string, to: string): Promise<void> {
    await this.marks.save({ projectId, seenTo: to });
  }

  public async findSummary(digestHash: string): Promise<ReportSummary | null> {
    const row = await this.summaries.findOneBy({ digestHash });
    return row
      ? { text: row.text, model: row.model, createdAt: row.createdAt, costUsd: row.costUsd }
      : null;
  }

  public async saveSummary(
    projectId: string,
    digestHash: string,
    summary: ReportSummary,
  ): Promise<void> {
    await this.summaries.save({ digestHash, projectId, ...summary });
  }
}
