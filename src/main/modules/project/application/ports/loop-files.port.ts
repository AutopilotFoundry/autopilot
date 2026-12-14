import type { AgentEvent, AgentNote, LoopFileKey, LoopLogLine } from '@shared/loop';

import type { Project } from '../../domain/project.entity';

// Журналы цикла с ротацией в архив: агент дописывает их, а читает поиском
export const MEMORY_KEYS = ['decisions', 'analysis'] as const;
export type MemoryKey = (typeof MEMORY_KEYS)[number];

export interface LoopFileContent {
  content: string;
  // Время изменения: по нему запись отклоняется, если файл поменялся, пока его правил человек
  mtimeMs: number | null;
}

// Файлы цикла в .autopilot: их читают и правят и агент, и человек, и сам цикл
export interface LoopFilesPort {
  ensureLayout(project: Project): Promise<void>;
  read(project: Project, key: LoopFileKey): Promise<LoopFileContent>;
  write(project: Project, key: LoopFileKey, content: string): Promise<number>;
  append(project: Project, key: LoopFileKey, content: string): Promise<void>;
  // Очередь указаний человека агенту (notes.json)
  readNotes(project: Project): Promise<AgentNote[]>;
  writeNotes(project: Project, notes: AgentNote[]): Promise<void>;
  // Вложение человека в .autopilot/attachments; возвращает имя сохранённого файла
  saveAttachment(project: Project, name: string, data: Buffer): Promise<string>;
  readAttachment(project: Project, file: string): Promise<Buffer>;
  attachmentPath(project: Project, file: string): string;
  appendLog(project: Project, line: LoopLogLine): Promise<void>;
  readLog(project: Project, limit: number): Promise<LoopLogLine[]>;
  archiveFailures(project: Project): Promise<void>;
  iterationLogPath(project: Project, iteration: number, suffix: string): string;
  readIterationEvents(project: Project, iteration: number): Promise<AgentEvent[]>;
  // Размер файла в символах вместе с его архивом: отметка, после которой отчёт ищет дописанное.
  // Ротация переносит начало файла в конец архива, так что архив и файл подряд — неизменная история
  length(project: Project, key: LoopFileKey): Promise<number>;
  // Дописанное после отметки по истории «архив + файл»; если её с тех пор переписали короче, отдаётся весь файл
  readSince(project: Project, key: LoopFileKey, offset: number): Promise<string>;
  // Переносит первые cut символов файла в конец архива. Дописанное за это время остаётся в файле.
  // false — файл переписан иначе (человеком), ничего не тронуто
  rotate(project: Project, key: MemoryKey, expected: string, cut: number): Promise<boolean>;
  archivePath(project: Project, key: MemoryKey): string;
  // До какого коммита каждый репозиторий уже проверен ревью (имя репозитория → sha); пусто — ревью ещё не было
  readReviewMarks(project: Project): Promise<Record<string, string>>;
  writeReviewMarks(project: Project, marks: Record<string, string>): Promise<void>;
}
