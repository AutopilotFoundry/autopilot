import { z } from 'zod';

import { PUBLISH_PLATFORMS } from '@shared/content';
import { PUBLICATION_STATUSES } from '@shared/publish';

import type { Publication, PublicationText } from '../../domain/publication';

import type { PublicationOrmEntity } from './publication-orm.entity';

const textSchema = z.object({
  title: z.string(),
  description: z.string().default(''),
  hashtags: z.array(z.string()).default([]),
});

export class PublicationMapper {
  public toDomain(row: PublicationOrmEntity): Publication {
    return {
      id: row.id,
      projectId: row.projectId,
      itemId: row.itemId,
      episode: row.episode,
      series: row.series,
      channel: row.channel,
      platform: PUBLISH_PLATFORMS.find(platform => platform === row.platform) ?? 'youtube',
      videoPath: row.videoPath,
      text: this.text(row.title),
      status: PUBLICATION_STATUSES.find(status => status === row.status) ?? 'failed',
      remoteId: row.remoteId,
      url: row.url,
      error: row.error,
      scheduledAt: row.scheduledAt,
      publishedAt: row.publishedAt,
      views: row.views,
      likes: row.likes,
      comments: row.comments,
      statsAt: row.statsAt,
      createdAt: row.createdAt,
    };
  }

  public toRow(publication: Publication): Omit<PublicationOrmEntity, never> {
    const { text, ...rest } = publication;
    return { ...rest, title: JSON.stringify(text) };
  }

  private text(stored: string): PublicationText {
    try {
      const parsed = textSchema.safeParse(JSON.parse(stored));
      if (parsed.success) return parsed.data;
    } catch {
      // Запись старого вида — просто заголовок строкой
    }
    return { title: stored, description: '', hashtags: [] };
  }
}
