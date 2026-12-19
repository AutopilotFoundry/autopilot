import { In, IsNull, LessThanOrEqual, MoreThanOrEqual, Not } from 'typeorm';
import type { DataSource, Repository } from 'typeorm';

import type { PublicationRepositoryPort } from '../../application/ports/publication-repository.port';
import type { Publication } from '../../domain/publication';

import { PublicationOrmEntity } from './publication-orm.entity';
import { PublicationMapper } from './publication.mapper';

export class PublicationRepository implements PublicationRepositoryPort {
  private readonly repository: Repository<PublicationOrmEntity>;
  private readonly mapper = new PublicationMapper();

  public constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(PublicationOrmEntity);
  }

  public async save(publication: Publication): Promise<void> {
    await this.repository.save(this.repository.create(this.mapper.toRow(publication)));
  }

  public async get(id: string): Promise<Publication | null> {
    const row = await this.repository.findOneBy({ id });
    return row ? this.mapper.toDomain(row) : null;
  }

  public async list(projectId: string, limit: number): Promise<Publication[]> {
    const rows = await this.repository.find({
      where: { projectId },
      order: { scheduledAt: 'DESC' },
      take: limit,
    });
    return rows.map(row => this.mapper.toDomain(row));
  }

  public async drafts(): Promise<Publication[]> {
    const rows = await this.repository.findBy({ status: 'draft' });
    return rows.map(row => this.mapper.toDomain(row));
  }

  public async due(now: string): Promise<Publication[]> {
    const rows = await this.repository.find({
      where: { status: 'scheduled', scheduledAt: LessThanOrEqual(now) },
      order: { scheduledAt: 'ASC' },
    });
    return rows.map(row => this.mapper.toDomain(row));
  }

  public async taken(projectId: string, channel: string, since: string): Promise<string[]> {
    const rows = await this.repository.find({
      where: {
        projectId,
        channel,
        status: In(['scheduled', 'uploading', 'published']),
        scheduledAt: MoreThanOrEqual(since),
      },
      select: { scheduledAt: true },
    });
    return rows.map(row => row.scheduledAt);
  }

  public async published(since: string): Promise<Publication[]> {
    const rows = await this.repository.find({
      where: { status: 'published', remoteId: Not(IsNull()), publishedAt: MoreThanOrEqual(since) },
    });
    return rows.map(row => this.mapper.toDomain(row));
  }

  public async publishedOf(projectId: string, since: string): Promise<Publication[]> {
    const rows = await this.repository.find({
      where: { projectId, status: 'published', publishedAt: MoreThanOrEqual(since) },
      order: { views: 'DESC' },
    });
    return rows.map(row => this.mapper.toDomain(row));
  }

  // Публикации, застрявшие в заливке после падения приложения: вернуть в расписание
  public async resetUploading(): Promise<void> {
    await this.repository.update({ status: 'uploading' }, { status: 'scheduled' });
  }
}
