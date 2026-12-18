import type { PublishPlatform } from '@shared/content';
import type { PublicationStatus } from '@shared/publish';

export interface PublicationText {
  title: string;
  description: string;
  hashtags: string[];
}

export interface Publication {
  id: string;
  projectId: string;
  itemId: string | null;
  episode: string;
  series: string | null;
  channel: string;
  platform: PublishPlatform;
  videoPath: string;
  text: PublicationText;
  status: PublicationStatus;
  remoteId: string | null;
  url: string | null;
  error: string | null;
  scheduledAt: string;
  publishedAt: string | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  statsAt: string | null;
  createdAt: string;
}
