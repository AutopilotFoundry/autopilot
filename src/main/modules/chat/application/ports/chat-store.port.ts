import type { ChatMessage } from '@shared/chat';

import type { Project } from '../../../project';

export interface StoredChat {
  sessionId: string | null;
  sessionAgent: string | null;
  messages: ChatMessage[];
}

export interface ChatStorePort {
  read(project: Project): Promise<StoredChat>;
  write(project: Project, chat: StoredChat): Promise<void>;
  archive(project: Project, stamp: string): Promise<void>;
}
