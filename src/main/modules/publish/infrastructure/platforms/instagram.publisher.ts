import { z } from 'zod';

import { instagramCredentialsSchema } from '@shared/publish';

import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import type {
  PublisherPort,
  UploadInput,
  UploadResult,
  VideoStats,
} from '../../application/ports/publisher.port';

import { call, caption, credentials, pause } from './http';

const GRAPH = 'https://graph.facebook.com/v21.0';
const POLL_MS = 5000;
const WAIT_POLLS = 120;

const containerSchema = z.object({ id: z.string(), uri: z.string().url().optional() });
const statusSchema = z.object({ status_code: z.string().optional() });
const publishedSchema = z.object({ id: z.string() });
const mediaSchema = z.object({
  like_count: z.number().optional(),
  comments_count: z.number().optional(),
  permalink: z.string().optional(),
});
const insightsSchema = z.object({
  data: z.array(z.object({ name: z.string(), values: z.array(z.object({ value: z.number() })) })),
});

// Instagram Reels через Graph API: контейнер с резюмируемой заливкой файла, ожидание обработки, публикация.
// Видимость у Reels одна — публичная; private и unlisted оставляют ролик только в ленте Reels без показа в профиле
export class InstagramPublisher implements PublisherPort {
  public readonly platform = 'instagram';

  public async upload(input: UploadInput): Promise<UploadResult> {
    const access = credentials(
      input.credentials,
      value => instagramCredentialsSchema.parse(value),
      this.platform,
    );
    const container = containerSchema.parse(
      await (
        await call(
          `${GRAPH}/${access.userId}/media`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${access.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              media_type: 'REELS',
              upload_type: 'resumable',
              caption: caption(input.title, input.description, input.hashtags).slice(0, 2200),
              share_to_feed: input.privacy === 'public',
            }),
            signal: input.signal,
          },
          this.platform,
        )
      ).json(),
    );
    if (!container.uri)
      throw new DomainError(
        'publish-failed',
        t('errors:publishNoSession', { platform: this.platform }),
      );
    await call(
      container.uri,
      {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${access.accessToken}`,
          offset: '0',
          file_size: String(input.video.length),
        },
        body: new Uint8Array(input.video),
        signal: input.signal,
      },
      this.platform,
    );
    for (let poll = 0; ; poll++) {
      const status = statusSchema.parse(
        await (
          await call(
            `${GRAPH}/${container.id}?fields=status_code`,
            { headers: { Authorization: `Bearer ${access.accessToken}` }, signal: input.signal },
            this.platform,
          )
        ).json(),
      );
      if (status.status_code === 'FINISHED') break;
      if (status.status_code === 'ERROR' || poll >= WAIT_POLLS)
        throw new DomainError(
          'publish-failed',
          t('errors:publishProcessing', { platform: this.platform }),
        );
      await pause(POLL_MS, input.signal);
    }
    const published = publishedSchema.parse(
      await (
        await call(
          `${GRAPH}/${access.userId}/media_publish`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${access.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ creation_id: container.id }),
            signal: input.signal,
          },
          this.platform,
        )
      ).json(),
    );
    return { remoteId: published.id, url: null };
  }

  public async stats(
    credentialsText: string,
    remoteId: string,
    signal: AbortSignal,
  ): Promise<VideoStats> {
    const access = credentials(
      credentialsText,
      value => instagramCredentialsSchema.parse(value),
      this.platform,
    );
    const headers = { Authorization: `Bearer ${access.accessToken}` };
    const media = mediaSchema.parse(
      await (
        await call(
          `${GRAPH}/${remoteId}?fields=like_count,comments_count,permalink`,
          { headers, signal },
          this.platform,
        )
      ).json(),
    );
    const insights = insightsSchema.parse(
      await (
        await call(`${GRAPH}/${remoteId}/insights?metric=views`, { headers, signal }, this.platform)
      ).json(),
    );
    return {
      views: insights.data.find(metric => metric.name === 'views')?.values[0]?.value ?? null,
      likes: media.like_count ?? null,
      comments: media.comments_count ?? null,
      url: media.permalink ?? null,
    };
  }
}
