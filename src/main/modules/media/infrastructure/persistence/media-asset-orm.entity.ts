import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// Сгенерированный ассет эпизода. Файл живёт в репозитории проекта и откатывается git, запись остаётся:
// по ней считается потраченный бюджет
@Entity('media_assets')
@Index('IDX_media_assets_project', ['projectId', 'createdAt'])
export class MediaAssetOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public id: string;

  @Column({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ name: 'item_id', type: 'varchar', nullable: true })
  public itemId: string | null;

  @Column({ name: 'iteration_id', type: 'varchar', nullable: true })
  public iterationId: string | null;

  @Column({ type: 'varchar' })
  public episode: string;

  @Column({ type: 'varchar' })
  public kind: string;

  @Column({ type: 'varchar' })
  public provider: string;

  @Column({ type: 'varchar' })
  public model: string;

  @Column({ type: 'text' })
  public prompt: string;

  @Column({ type: 'varchar', nullable: true })
  public path: string | null;

  @Column({ name: 'cost_usd', type: 'real', default: 0 })
  public costUsd: number;

  @Column({ type: 'varchar' })
  public status: string;

  @Column({ type: 'text', nullable: true })
  public error: string | null;

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;
}
