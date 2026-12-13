import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('loop_runs')
export class LoopRunOrmEntity {
  @PrimaryColumn({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ type: 'varchar', nullable: true })
  public branch: string | null;

  @Column({ name: 'started_at', type: 'varchar' })
  public startedAt: string;

  @Column({ type: 'integer', default: 0 })
  public iterations: number;

  @Column({ name: 'cost_usd', type: 'real', default: 0 })
  public costUsd: number;
}
