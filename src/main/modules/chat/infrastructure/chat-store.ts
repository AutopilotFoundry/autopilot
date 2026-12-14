import { mkdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

import { chatMessageSchema } from '@shared/chat';

import { isMissingFile, writeFileAtomic } from '../../../platform/files/atomic-write';
import type { Project } from '../../project';
import type { ChatStorePort, StoredChat } from '../application/ports/chat-store.port';

const CHAT_FILE = 'chat.json';
const ARCHIVE_DIR = 'chat-archive';

const storedSchema = z.object({
  // Сессия агента, которую можно продолжить (Claude --resume), и агент, чья она
  sessionId: z.string().nullable().default(null),
  sessionAgent: z.string().nullable().default(null),
  messages: z.array(chatMessageSchema).default([]),
});

// Разговор проекта лежит в его папке цикла: переезжает вместе с проектом и не нужен базе приложения
export class ChatStore implements ChatStorePort {
  public async read(project: Project): Promise<StoredChat> {
    const content = await readFile(this.path(project), 'utf8').catch((error: unknown) => {
      if (isMissingFile(error)) return '{}';
      throw error;
    });
    const parsed = storedSchema.safeParse(safeJson(content));
    return parsed.success ? parsed.data : { sessionId: null, sessionAgent: null, messages: [] };
  }

  public async write(project: Project, chat: StoredChat): Promise<void> {
    await mkdir(project.loopDir, { recursive: true });
    await writeFileAtomic(this.path(project), `${JSON.stringify(chat, null, 2)}\n`);
  }

  // Новый разговор: прежний уходит в chat-archive с отметкой времени, ничего не стирается
  public async archive(project: Project, stamp: string): Promise<void> {
    const dir = join(project.loopDir, ARCHIVE_DIR);
    await mkdir(dir, { recursive: true });
    await rename(this.path(project), join(dir, `chat-${stamp.replace(/[:.]/g, '-')}.json`)).catch(
      (error: unknown) => {
        if (!isMissingFile(error)) throw error;
      },
    );
  }

  private path(project: Project): string {
    return join(project.loopDir, CHAT_FILE);
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
