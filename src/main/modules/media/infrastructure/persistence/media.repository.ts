import { randomUUID } from 'node:crypto';
import { MoreThanOrEqual } from 'typeorm';
import type { DataSource, Repository } from 'typeorm';

import type { MediaAssetView } from '@shared/media';

import type {
  MediaRepositoryPort,
  NewMediaAsset,
} from '../../application/ports/media-repository.port';

import { MediaAssetOrmEntity } from './media-asset-orm.entity';
import { MediaAssetMapper } from './media-asset.mapper';

export class MediaRepository implements MediaRepositoryPort {
  private readonly repository: Repository<MediaAssetOrmEntity>;
  private readonly mapper = new MediaAssetMapper();

  public constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(MediaAssetOrmEntity);
  }

  public async add(asset: NewMediaAsset): Promise<MediaAssetView> {
    const row = this.repository.create({ id: randomUUID(), ...asset });
    return this.mapper.toView(await this.repository.save(row));
  }

  public async list(
    projectId: string,
    episode: string | null,
    limit: number,
  ): Promise<MediaAssetView[]> {
    const rows = await this.repository.find({
      where: episode ? { projectId, episode } : { projectId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
    return rows.map(row => this.mapper.toView(row));
  }

  public async spentSince(projectId: string, since: string): Promise<number> {
    const rows = await this.repository.find({
      where: { projectId, createdAt: MoreThanOrEqual(since) },
      select: { costUsd: true },
    });
    return rows.reduce((sum, row) => sum + row.costUsd, 0);
  }

  public async spentOnEpisode(projectId: string, episode: string): Promise<number> {
    const rows = await this.repository.find({
      where: { projectId, episode },
      select: { costUsd: true },
    });
    return rows.reduce((sum, row) => sum + row.costUsd, 0);
  }
}
