import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// До какого момента человек смотрел отчёт по проекту
@Entity('report_marks')
export class ReportMarkOrmEntity {
  @PrimaryColumn({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ name: 'seen_to', type: 'varchar' })
  public seenTo: string;
}

// Пересказ модели по хешу выжимки: тот же период без нового не стоит второго запроса
@Entity('report_summaries')
export class ReportSummaryOrmEntity {
  @PrimaryColumn({ name: 'digest_hash', type: 'varchar' })
  public digestHash: string;

  @Index('IDX_report_summaries_project_id')
  @Column({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ type: 'text' })
  public text: string;

  @Column({ type: 'varchar' })
  public model: string;

  @Column({ name: 'cost_usd', type: 'real', nullable: true })
  public costUsd: number | null;

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;
}
