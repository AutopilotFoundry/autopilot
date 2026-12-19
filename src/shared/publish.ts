import { z } from 'zod';

import type { PublishPlatform } from './content';

// Путь публикации: draft — ждёт готового рендера; review — ждёт одобрения человека; scheduled — встала в расписание;
// uploading — заливается; published — вышла; failed — не вышла (ошибка в записи); rejected — человек отказал
export const PUBLICATION_STATUSES = [
  'draft',
  'review',
  'scheduled',
  'uploading',
  'published',
  'failed',
  'rejected',
] as const;
export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export interface PublicationView {
  id: string;
  itemId: string | null;
  episode: string;
  series: string | null;
  channel: string;
  platform: PublishPlatform;
  title: string;
  status: PublicationStatus;
  url: string | null;
  error: string | null;
  scheduledAt: string;
  publishedAt: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  statsAt: string | null;
  // Готовый ролик эпизода (абсолютный путь) — окно открывает его плеером системы; null — рендера ещё нет
  videoFile: string | null;
}

export const PUBLICATION_ACTIONS = ['approve', 'reject', 'retry', 'now'] as const;
export type PublicationAction = (typeof PUBLICATION_ACTIONS)[number];

// Выпуск эпизода от агента: заголовок и описание для площадок, рубрика выбирает каналы
export const releaseRequestSchema = z.object({
  episode: z.string().regex(/^[\w-]{1,60}$/),
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000).default(''),
  series: z.string().trim().max(80).optional(),
  hashtags: z.array(z.string().trim().min(1).max(60)).max(15).default([]),
});
export type ReleaseRequest = z.infer<typeof releaseRequestSchema>;

// Доступы площадок, которые человек вставляет в настройки приложения (секрет площадка:аккаунт)
export const youtubeCredentialsSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  refreshToken: z.string().min(1),
});
export const tiktokCredentialsSchema = z.object({
  clientKey: z.string().min(1),
  clientSecret: z.string().min(1),
  refreshToken: z.string().min(1),
});
export const instagramCredentialsSchema = z.object({
  accessToken: z.string().min(1),
  userId: z.string().min(1),
});
