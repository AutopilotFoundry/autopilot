import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { HumanCheckState, MergeState, TaskOrigin, TaskStatus } from '@shared/tasks';

// Задача бэклога (возможность). Списки и словари — JSON текстом: читаются только целиком вместе с задачей
@Entity('backlog_items')
// Открытые задачи проекта по порядку и история по статусу
@Index('IDX_backlog_items_project_status_position', ['projectId', 'status', 'position'])
export class BacklogItemOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public id: string;

  @Column({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ type: 'text' })
  public title: string;

  @Column({ type: 'text', default: '' })
  public body: string;

  @Column({ type: 'text', default: '[]' })
  public tags: string;

  @Column({ type: 'varchar' })
  public status: TaskStatus;

  @Column({ type: 'varchar' })
  public origin: TaskOrigin;

  @Column({ type: 'integer' })
  public position: number;

  @Column({ type: 'text', nullable: true })
  public note: string | null;

  @Column({ type: 'boolean', default: false })
  public specced: boolean;

  @Column({ type: 'text', default: '' })
  public goal: string;

  @Column({ type: 'text', default: '[]' })
  public requirements: string;

  @Column({ name: 'out_of_scope', type: 'text', default: '[]' })
  public outOfScope: string;

  @Column({ type: 'varchar', nullable: true })
  public branch: string | null;

  @Column({ name: 'review_returns', type: 'integer', default: 0 })
  public reviewReturns: number;

  @Column({ name: 'pm_returns', type: 'integer', default: 0 })
  public pmReturns: number;

  @Column({ name: 'last_returned', type: 'text', default: '[]' })
  public lastReturned: string;

  @Column({ type: 'text', default: '[]' })
  public after: string;

  @Column({ name: 'merge_state', type: 'varchar', nullable: true })
  public mergeState: MergeState | null;

  @Column({ name: 'human_check', type: 'varchar', nullable: true })
  public humanCheck: HumanCheckState | null;

  @Column({ type: 'text', default: '{}' })
  public bases: string;

  @Column({ type: 'text', default: '{}' })
  public reviewed: string;

  @Column({ type: 'text', default: '{}' })
  public accepted: string;

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;

  @Column({ name: 'finished_at', type: 'varchar', nullable: true })
  public finishedAt: string | null;

  // Итерация, в которой задачу завёл или закрыл агент: откат итерации отменяет эти изменения
  @Index('IDX_backlog_items_created_by')
  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  public createdBy: string | null;

  @Index('IDX_backlog_items_finished_by')
  @Column({ name: 'finished_by', type: 'varchar', nullable: true })
  public finishedBy: string | null;
}
