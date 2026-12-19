import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// Публикация ролика эпизода в один канал: от черновика до вышедшего ролика со статистикой
@Entity('publications')
@Index('IDX_publications_project', ['projectId', 'scheduledAt'])
export class PublicationOrmEntity {
  @PrimaryColumn({ type: 'varchar' })
  public id: string;

  @Column({ name: 'project_id', type: 'varchar' })
  public projectId: string;

  @Column({ name: 'item_id', type: 'varchar', nullable: true })
  public itemId: string | null;

  @Column({ type: 'varchar' })
  public episode: string;

  @Column({ type: 'varchar', nullable: true })
  public series: string | null;

  @Column({ type: 'varchar' })
  public channel: string;

  @Column({ type: 'varchar' })
  public platform: string;

  // Ролик эпизода в папке цикла (releases/<эпизод>.mp4), относительно корня проекта
  @Column({ name: 'video_path', type: 'varchar' })
  public videoPath: string;

  // JSON { title, description, hashtags }
  @Column({ type: 'text' })
  public title: string;

  @Column({ type: 'varchar' })
  public status: string;

  @Column({ name: 'remote_id', type: 'varchar', nullable: true })
  public remoteId: string | null;

  @Column({ type: 'varchar', nullable: true })
  public url: string | null;

  @Column({ type: 'text', nullable: true })
  public error: string | null;

  @Column({ name: 'scheduled_at', type: 'varchar' })
  public scheduledAt: string;

  @Column({ name: 'published_at', type: 'varchar', nullable: true })
  public publishedAt: string | null;

  @Column({ type: 'integer', nullable: true })
  public views: number | null;

  @Column({ type: 'integer', nullable: true })
  public likes: number | null;

  @Column({ type: 'integer', nullable: true })
  public comments: number | null;

  @Column({ name: 'stats_at', type: 'varchar', nullable: true })
  public statsAt: string | null;

  @Column({ name: 'created_at', type: 'varchar' })
  public createdAt: string;
}
