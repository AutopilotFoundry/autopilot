import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

import type { TaskOrigin, TaskStatus } from '@shared/tasks';

// Подзадача: часть задачи бэклога на одну итерацию агента
@Entity('backlog_subtasks')
@Index('IDX_backlog_subtasks_item_position', ['itemId', 'position'])
export class SubtaskOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public id: string;

  @Column({ name: 'item_id', type: 'varchar' })
  public itemId: string;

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

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;

  @Column({ name: 'finished_at', type: 'varchar', nullable: true })
  public finishedAt: string | null;

  @Index('IDX_backlog_subtasks_created_by')
  @Column({ name: 'created_by', type: 'varchar', nullable: true })
  public createdBy: string | null;

  @Index('IDX_backlog_subtasks_finished_by')
  @Column({ name: 'finished_by', type: 'varchar', nullable: true })
  public finishedBy: string | null;
}
