import type { ChatArchiveEntry, ChatMessage } from '@shared/chat';

import type { Project } from '../../../project';

export interface StoredChat {
  sessionId: string | null;
  sessionAgent: string | null;
  contextTokens: number | null;
  messages: ChatMessage[];
}

export interface ChatStorePort {
  read(project: Project): Promise<StoredChat>;
  write(project: Project, chat: StoredChat): Promise<void>;
  archive(project: Project, stamp: string): Promise<void>;
  archives(project: Project): Promise<ChatArchiveEntry[]>;
  // Разговор из архива становится текущим; текущий, если он не пуст, уходит в архив
  restore(project: Project, archiveId: string, stamp: string): Promise<void>;
}
