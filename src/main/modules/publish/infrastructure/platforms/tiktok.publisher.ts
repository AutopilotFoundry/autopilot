import { z } from 'zod';

import { tiktokCredentialsSchema } from '@shared/publish';

import type {
  PublisherPort,
  UploadInput,
  UploadResult,
  VideoStats,
} from '../../application/ports/publisher.port';

import { call, caption, credentials } from './http';

const API = 'https://open.tiktokapis.com/v2';
const tokenSchema = z.object({ access_token: z.string() });
const initSchema = z.object({
  data: z.object({ publish_id: z.string(), upload_url: z.string().url() }),
});
const statusSchema = z.object({
  data: z.object({
    status: z.string(),
    publicaly_available_post_id: z.array(z.union([z.string(), z.number()])).optional(),
  }),
});
const querySchema = z.object({
  data: z.object({
    videos: z.array(
      z.object({
        view_count: z.number().optional(),
        like_count: z.number().optional(),
        comment_count: z.number().optional(),
        share_url: z.string().optional(),
      }),
    ),
  }),
});

// Видимость TikTok: приложение без аудита публикует только SELF_ONLY
const PRIVACY = {
  private: 'SELF_ONLY',
  unlisted: 'SELF_ONLY',
  public: 'PUBLIC_TO_EVERYONE',
} as const;

// TikTok Content Posting API: прямая публикация файлом одним куском (до 64 МБ — короткому ролику хватает).
// Ролик помечается как ИИ-контент (is_aigc). Id задания становится id ролика, когда TikTok его опубликует
export class TiktokPublisher implements PublisherPort {
  public readonly platform = 'tiktok';

  public async upload(input: UploadInput): Promise<UploadResult> {
    const token = await this.token(input.credentials, input.signal);
    const size = input.video.length;
    const init = initSchema.parse(
      await (
        await call(
          `${API}/post/publish/video/init/`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json; charset=UTF-8',
            },
            body: JSON.stringify({
              post_info: {
                title: caption(input.title, input.description, input.hashtags).slice(0, 2200),
                privacy_level: PRIVACY[input.privacy],
                is_aigc: true,
              },
              source_info: {
                source: 'FILE_UPLOAD',
                video_size: size,
                chunk_size: size,
                total_chunk_count: 1,
              },
            }),
            signal: input.signal,
          },
          this.platform,
        )
      ).json(),
    );
    await call(
      init.data.upload_url,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes 0-${size - 1}/${size}` },
        body: new Uint8Array(input.video),
        signal: input.signal,
      },
      this.platform,
    );
    return { remoteId: init.data.publish_id, url: null };
  }

  public async stats(
    credentialsText: string,
    remoteId: string,
    signal: AbortSignal,
  ): Promise<VideoStats> {
    const token = await this.token(credentialsText, signal);
    const headers = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    };
    let videoId = remoteId;
    if (remoteId.startsWith('v_')) {
      // Id задания: ролик ещё мог не выйти — его id появится в статусе
      const status = statusSchema.parse(
        await (
          await call(
            `${API}/post/publish/status/fetch/`,
            { method: 'POST', headers, body: JSON.stringify({ publish_id: remoteId }), signal },
            this.platform,
          )
        ).json(),
      );
      const posted = status.data.publicaly_available_post_id?.[0];
      if (posted === undefined) return { views: null, likes: null, comments: null };
      videoId = String(posted);
    }
    const query = querySchema.parse(
      await (
        await call(
          `${API}/video/query/?fields=id,view_count,like_count,comment_count,share_url`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({ filters: { video_ids: [videoId] } }),
            signal,
          },
          this.platform,
        )
      ).json(),
    );
    const video = query.data.videos[0];
    return {
      views: video?.view_count ?? null,
      likes: video?.like_count ?? null,
      comments: video?.comment_count ?? null,
      remoteId: videoId,
      url: video?.share_url ?? null,
    };
  }

  private async token(text: string, signal: AbortSignal): Promise<string> {
    const access = credentials(text, value => tiktokCredentialsSchema.parse(value), this.platform);
    const response = await call(
      `${API}/oauth/token/`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_key: access.clientKey,
          client_secret: access.clientSecret,
          grant_type: 'refresh_token',
          refresh_token: access.refreshToken,
        }),
        signal,
      },
      this.platform,
    );
    return tokenSchema.parse(await response.json()).access_token;
  }
}
