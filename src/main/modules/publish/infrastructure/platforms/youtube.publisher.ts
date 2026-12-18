import { z } from 'zod';

import { youtubeCredentialsSchema } from '@shared/publish';

import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';
import type {
  PublisherPort,
  UploadInput,
  UploadResult,
  VideoStats,
} from '../../application/ports/publisher.port';

import { call, credentials } from './http';

const tokenSchema = z.object({ access_token: z.string() });
const videoSchema = z.object({ id: z.string() });
const statsSchema = z.object({
  items: z.array(
    z.object({
      statistics: z.object({
        viewCount: z.string().optional(),
        likeCount: z.string().optional(),
        commentCount: z.string().optional(),
      }),
    }),
  ),
});

// YouTube Shorts через Data API v3: доступ — OAuth клиент и refresh token, заливка резюмируемая.
// Ролик помечается как содержащий синтетический контент (containsSyntheticMedia)
export class YoutubePublisher implements PublisherPort {
  public readonly platform = 'youtube';

  public async upload(input: UploadInput): Promise<UploadResult> {
    const token = await this.token(input.credentials, input.signal);
    const tags = input.hashtags.map(tag => tag.replace(/^#/, ''));
    const description = [
      input.description,
      input.hashtags.map(tag => (tag.startsWith('#') ? tag : `#${tag}`)).join(' '),
      '#Shorts',
    ]
      .filter(Boolean)
      .join('\n\n');
    const session = await call(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'video/mp4',
          'X-Upload-Content-Length': String(input.video.length),
        },
        body: JSON.stringify({
          snippet: { title: input.title.slice(0, 100), description, tags },
          status: {
            privacyStatus: input.privacy,
            selfDeclaredMadeForKids: false,
            containsSyntheticMedia: true,
          },
        }),
        signal: input.signal,
      },
      this.platform,
    );
    const location = session.headers.get('location');
    if (!location)
      throw new DomainError(
        'publish-failed',
        t('errors:publishNoSession', { platform: this.platform }),
      );
    const uploaded = videoSchema.parse(
      await (
        await call(
          location,
          {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'video/mp4' },
            body: new Uint8Array(input.video),
            signal: input.signal,
          },
          this.platform,
        )
      ).json(),
    );
    return { remoteId: uploaded.id, url: `https://youtube.com/shorts/${uploaded.id}` };
  }

  public async stats(
    credentialsText: string,
    remoteId: string,
    signal: AbortSignal,
  ): Promise<VideoStats> {
    const token = await this.token(credentialsText, signal);
    const parsed = statsSchema.parse(
      await (
        await call(
          `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${encodeURIComponent(remoteId)}`,
          { headers: { Authorization: `Bearer ${token}` }, signal },
          this.platform,
        )
      ).json(),
    );
    const statistics = parsed.items[0]?.statistics;
    return {
      views: count(statistics?.viewCount),
      likes: count(statistics?.likeCount),
      comments: count(statistics?.commentCount),
    };
  }

  private async token(text: string, signal: AbortSignal): Promise<string> {
    const access = credentials(text, value => youtubeCredentialsSchema.parse(value), this.platform);
    const response = await call(
      'https://oauth2.googleapis.com/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: access.clientId,
          client_secret: access.clientSecret,
          refresh_token: access.refreshToken,
          grant_type: 'refresh_token',
        }),
        signal,
      },
      this.platform,
    );
    return tokenSchema.parse(await response.json()).access_token;
  }
}

function count(value: string | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}
