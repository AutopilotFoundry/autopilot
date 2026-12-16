import { mkdir, readdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

import { chatMessageSchema } from '@shared/chat';
import type { ChatArchiveEntry } from '@shared/chat';

import { isMissingFile, writeFileAtomic } from '../../../platform/files/atomic-write';
import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import type { Project } from '../../project';
import type { ChatStorePort, StoredChat } from '../application/ports/chat-store.port';

import type { ClaudeTranscripts } from './claude-transcripts';

const CHAT_FILE = 'chat.json';
const ARCHIVE_DIR = 'chat-archive';
// Имя файла архива: только так, без путей — id из интерфейса не выведет за папку архива
const ARCHIVE_FILE = /^chat-[\w-]+\.json$/;
const EMPTY_CHAT = { sessionId: null, sessionAgent: null, contextTokens: null, messages: [] };

const storedSchema = z.object({
  // Сессия агента, которую можно продолжить (Claude --resume), и агент, чья она
  sessionId: z.string().nullable().default(null),
  sessionAgent: z.string().nullable().default(null),
  contextTokens: z.number().nullable().default(null),
  messages: z.array(chatMessageSchema).default([]),
});

// Разговор проекта лежит в его папке цикла: переезжает вместе с проектом и не нужен базе приложения
export class ChatStore implements ChatStorePort {
  public constructor(private readonly transcripts: ClaudeTranscripts) {}

  public async read(project: Project): Promise<StoredChat> {
    const content = await readFile(this.path(project), 'utf8').catch((error: unknown) => {
      if (isMissingFile(error)) return '{}';
      throw error;
    });
    const parsed = storedSchema.safeParse(safeJson(content));
    return parsed.success ? this.withContext(parsed.data) : EMPTY_CHAT;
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

  // Архив новыми сверху. Файлы читаются целиком: их немного, а заголовок и размер нужны из содержимого
  public async archives(project: Project): Promise<ChatArchiveEntry[]> {
    const dir = join(project.loopDir, ARCHIVE_DIR);
    const names = await readdir(dir).catch((error: unknown) => {
      if (isMissingFile(error)) return [];
      throw error;
    });
    const files = names
      .filter(name => ARCHIVE_FILE.test(name))
      .sort()
      .reverse();
    const entries = await Promise.all(
      files.map(async (name): Promise<ChatArchiveEntry | null> => {
        const parsed = storedSchema.safeParse(
          safeJson(await readFile(join(dir, name), 'utf8').catch(() => '')),
        );
        if (!parsed.success || parsed.data.messages.length === 0) return null;
        const { messages, contextTokens } = await this.withContext(parsed.data);
        const first = messages.find(message => message.role === 'user');
        return {
          id: name,
          title: (first?.text ?? t('journal:chat.noMessages')).split('\n')[0]?.slice(0, 160) ?? '',
          messages: messages.length,
          startedAt: messages[0]?.at ?? null,
          lastAt: messages.at(-1)?.at ?? null,
          contextTokens,
        };
      }),
    );
    return entries.filter((entry): entry is ChatArchiveEntry => entry !== null);
  }

  public async restore(project: Project, archiveId: string, stamp: string): Promise<void> {
    if (!ARCHIVE_FILE.test(archiveId))
      throw new DomainError('chat-archive-missing', t('errors:chatArchiveMissing'));
    const source = join(project.loopDir, ARCHIVE_DIR, archiveId);
    const current = await this.read(project);
    if (current.messages.length > 0) await this.archive(project, stamp);
    await rename(source, this.path(project)).catch((error: unknown) => {
      if (isMissingFile(error))
        throw new DomainError('chat-archive-missing', t('errors:chatArchiveMissing'));
      throw error;
    });
  }

  // Разговор старше учёта токенов: контекст берётся из стенограммы его сессии Claude, если она есть
  private async withContext(chat: StoredChat): Promise<StoredChat> {
    if (chat.contextTokens !== null || chat.sessionId === null) return chat;
    if (!chat.sessionAgent?.startsWith('claude')) return chat;
    return { ...chat, contextTokens: await this.transcripts.lastContext(chat.sessionId) };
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
