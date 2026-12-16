import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Пачка правок стоящих задач, сделанная агентом: прежние значения полей и места задач. Откат итерации возвращает их
// в обратном порядке пачек
@Entity('backlog_edits')
@Index('IDX_backlog_edits_iteration', ['iterationId'])
export class BacklogEditOrmEntity {
  @PrimaryGeneratedColumn('increment')
  public id: number;

  @Column({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ name: 'iteration_id', type: 'varchar' })
  public iterationId: string;

  // JSON EditUndo: прежние поля правленых задач и места всех открытых задач, если пачка их двигала
  @Column({ type: 'text' })
  public before: string;

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;
}
