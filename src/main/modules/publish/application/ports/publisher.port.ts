import type { PublishPlatform, PublishPrivacy } from '@shared/content';

export interface UploadInput {
  // JSON доступа из секрета площадка:аккаунт
  credentials: string;
  video: Buffer;
  title: string;
  description: string;
  hashtags: string[];
  privacy: PublishPrivacy;
  signal: AbortSignal;
}

export interface UploadResult {
  remoteId: string;
  url: string | null;
}

export interface VideoStats {
  views: number | null;
  likes: number | null;
  comments: number | null;
  // Площадка выдала окончательный id ролика вместо id задания (TikTok)
  remoteId?: string;
  url?: string | null;
}

// Адаптер площадки: залить ролик с пометкой ИИ-контента и прочитать его статистику
export interface PublisherPort {
  readonly platform: PublishPlatform;
  upload(input: UploadInput): Promise<UploadResult>;
  stats(credentials: string, remoteId: string, signal: AbortSignal): Promise<VideoStats>;
}
