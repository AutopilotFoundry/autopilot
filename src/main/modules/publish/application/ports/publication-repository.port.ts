import type { Publication } from '../../domain/publication';

export interface PublicationRepositoryPort {
  save(publication: Publication): Promise<void>;
  get(id: string): Promise<Publication | null>;
  list(projectId: string, limit: number): Promise<Publication[]>;
  drafts(): Promise<Publication[]>;
  due(now: string): Promise<Publication[]>;
  taken(projectId: string, channel: string, since: string): Promise<string[]>;
  published(since: string): Promise<Publication[]>;
  publishedOf(projectId: string, since: string): Promise<Publication[]>;
  resetUploading(): Promise<void>;
}
