import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity('projects')
export class ProjectOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public id: string;

  @Column({ name: 'root_dir', type: 'varchar', unique: true })
  public rootDir: string;

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;
}
