import type { AgentEvent, AgentNote, LoopFileKey, LoopLogLine } from '@shared/loop';

import type { Project } from '../../domain/project.entity';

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
  // Размер файла в символах: отметка, после которой отчёт ищет дописанное
  length(project: Project, key: LoopFileKey): Promise<number>;
  // Дописанное после отметки; если файл с тех пор переписан короче, отдаётся весь файл
  readSince(project: Project, key: LoopFileKey, offset: number): Promise<string>;
}
