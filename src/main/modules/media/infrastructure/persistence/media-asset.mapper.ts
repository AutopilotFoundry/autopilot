import { GENERATOR_KINDS } from '@shared/content';
import { MEDIA_STATUSES } from '@shared/media';
import type { MediaAssetView } from '@shared/media';

import type { MediaAssetOrmEntity } from './media-asset-orm.entity';

export class MediaAssetMapper {
  public toView(row: MediaAssetOrmEntity): MediaAssetView {
    return {
      id: row.id,
      itemId: row.itemId,
      episode: row.episode,
      kind: GENERATOR_KINDS.find(kind => kind === row.kind) ?? 'image',
      provider: row.provider,
      model: row.model,
      prompt: row.prompt,
      path: row.path,
      costUsd: row.costUsd,
      status: MEDIA_STATUSES.find(status => status === row.status) ?? 'failed',
      error: row.error,
      createdAt: row.createdAt,
    };
  }
}
