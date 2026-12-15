import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { IterationKind, IterationOutcome } from '@shared/loop';

@Entity('iterations')
@Index('IDX_iterations_project_number', ['projectId', 'number'], { unique: true })
// Фильтр истории по итогу идёт страницами от новых к старым
@Index('IDX_iterations_project_outcome_number', ['projectId', 'outcome', 'number'])
export class IterationOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public id: string;

  @Column({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ type: 'integer' })
  public number: number;

  @Column({ type: 'varchar' })
  public kind: IterationKind;

  @Column({ type: 'text', nullable: true })
  public task: string | null;

  // Задача и подзадача итерации, JSON снимком на старте
  @Column({ type: 'text', nullable: true })
  public work: string | null;

  @Column({ type: 'varchar' })
  public model: string;

  @Column({ type: 'varchar' })
  public effort: string;

  @Column({ type: 'varchar', nullable: true })
  public branch: string | null;

  @Column({ name: 'started_at', type: 'varchar' })
  public startedAt: string;

  @Column({ name: 'finished_at', type: 'varchar', nullable: true })
  public finishedAt: string | null;

  @Index('IDX_iterations_outcome')
  @Column({ type: 'varchar' })
  public outcome: IterationOutcome;

  @Column({ name: 'fix_attempts', type: 'integer', default: 0 })
  public fixAttempts: number;

  // Коммиты итерации JSON списком: читаются только целиком вместе с итерацией
  @Column({ type: 'text', default: '[]' })
  public commits: string;

  @Column({ type: 'text', nullable: true })
  public reason: string | null;

  @Column({ name: 'failed_branch', type: 'varchar', nullable: true })
  public failedBranch: string | null;

  @Column({ name: 'cost_usd', type: 'real', nullable: true })
  public costUsd: number | null;

  @Column({ type: 'integer', nullable: true })
  public turns: number | null;

  // Расход токенов по моделям, JSON
  @Column({ type: 'text', nullable: true })
  public usage: string | null;

  @Column({ name: 'agent_pid', type: 'integer', nullable: true })
  public agentPid: number | null;

  // Ревью человека, JSON: решение, комментарий, время
  @Column({ type: 'text', nullable: true })
  public review: string | null;

  @Column({ type: 'varchar', nullable: true })
  public agent: string | null;

  // Размеры файлов памяти цикла на старте итерации, JSON
  @Column({ name: 'file_marks', type: 'text', nullable: true })
  public fileMarks: string | null;
}
