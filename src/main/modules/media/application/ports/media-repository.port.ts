import type { MediaAssetView, MediaStatus } from '@shared/media';

export interface NewMediaAsset {
  projectId: string;
  itemId: string | null;
  iterationId: string | null;
  episode: string;
  kind: string;
  provider: string;
  model: string;
  prompt: string;
  path: string | null;
  costUsd: number;
  status: MediaStatus;
  error: string | null;
  createdAt: string;
}

export interface MediaRepositoryPort {
  add(asset: NewMediaAsset): Promise<MediaAssetView>;
  list(projectId: string, episode: string | null, limit: number): Promise<MediaAssetView[]>;
  spentSince(projectId: string, since: string): Promise<number>;
  spentOnEpisode(projectId: string, episode: string): Promise<number>;
}
