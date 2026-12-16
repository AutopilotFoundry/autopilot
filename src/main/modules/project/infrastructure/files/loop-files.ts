import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

import { agentNoteSchema, ATTACHMENT_FILE, ATTACHMENTS_DIR, LOOP_FILE_KEYS } from '@shared/loop';
import type { AgentEvent, AgentNote, LoopFileKey, LoopLogLine } from '@shared/loop';

import { isMissingFile, writeFileAtomic } from '../../../../platform/files/atomic-write';
import { t } from '../../../../shared/i18n';
import type {
  LoopFileContent,
  LoopFilesPort,
  MemoryKey,
} from '../../application/ports/loop-files.port';
import type { Project } from '../../domain/project.entity';

export const LOOP_FILE_NAMES: Record<LoopFileKey, string> = {
  prompt: 'prompt.md',
  fixPrompt: 'fix-prompt.md',
  decisions: 'decisions.md',
  analysis: 'analysis.md',
  failures: 'failures.md',
};

// Очередь указаний человека агенту: JSON, потому что у каждого указания своя область действия
export const NOTES_FILE_NAME = 'notes.json';

const LOG_FILE = 'loop.jsonl';
// Старшие записи журналов decisions и analysis: агент ищет по ним, когда задача касается старого решения
export const ARCHIVE_DIR = 'archive';
// Отметки ревью кода: последний проверенный коммит каждого репозитория
const REVIEW_MARKS_FILE = 'review-marks.json';
const FAILURES_ARCHIVE = 'failures-archive.md';

const logLineSchema = z.object({
  at: z.string(),
  level: z.enum(['info', 'warn', 'error']),
  text: z.string(),
});

// Разбор сохранённого потока агента — его даёт модуль цикла, файлы только хранят
export type AgentLogParser = (content: string) => AgentEvent[];

export class LoopFiles implements LoopFilesPort {
  public constructor(private readonly parseAgentLog: AgentLogParser) {}

  public async ensureLayout(project: Project): Promise<void> {
    await mkdir(project.logsDir, { recursive: true });
    await Promise.all(
      LOOP_FILE_KEYS.map(key => writeFile(this.path(project, key), '', { flag: 'a' })),
    );
  }

  public async read(project: Project, key: LoopFileKey): Promise<LoopFileContent> {
    const file = this.path(project, key);
    try {
      const [content, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
      return { content, mtimeMs: info.mtimeMs };
    } catch (error) {
      if (isMissingFile(error)) return { content: '', mtimeMs: null };
      throw error;
    }
  }

  public async write(project: Project, key: LoopFileKey, content: string): Promise<number> {
    const file = this.path(project, key);
    await writeFileAtomic(file, content);
    return (await stat(file)).mtimeMs;
  }

  public async append(project: Project, key: LoopFileKey, content: string): Promise<void> {
    if (!content) return;
    await mkdir(project.loopDir, { recursive: true });
    await appendFile(this.path(project, key), content, 'utf8');
  }

  public async saveAttachment(project: Project, name: string, data: Buffer): Promise<string> {
    // Имя без путей и служебных символов; приставка делает его уникальным, расширение сохраняется
    const safe =
      name
        .normalize('NFC')
        .replace(/[^\w.\-а-яё]+/gi, '_')
        .replace(/^[._]+/, '')
        .slice(-120) || 'file';
    const file = `${randomBytes(4).toString('hex')}-${safe}`;
    if (!ATTACHMENT_FILE.test(file)) throw new Error(t('journal:files.badAttachment', { name }));
    await mkdir(join(project.loopDir, ATTACHMENTS_DIR), { recursive: true });
    await writeFile(this.attachmentPath(project, file), data, { flag: 'wx' });
    return file;
  }

  public async readAttachment(project: Project, file: string): Promise<Buffer> {
    if (!ATTACHMENT_FILE.test(file))
      throw new Error(t('journal:files.badAttachment', { name: file }));
    return readFile(this.attachmentPath(project, file));
  }

  public attachmentPath(project: Project, file: string): string {
    return join(project.loopDir, ATTACHMENTS_DIR, file);
  }

  // Испорченный руками файл не роняет цикл: неразборчивые записи пропускаются
  public async readNotes(project: Project): Promise<AgentNote[]> {
    const content = await readFile(join(project.loopDir, NOTES_FILE_NAME), 'utf8').catch(
      (error: unknown) => {
        if (isMissingFile(error)) return '[]';
        throw error;
      },
    );
    const list = z.array(z.unknown()).safeParse(safeJson(content));
    if (!list.success) return [];
    return list.data.flatMap(entry => {
      const parsed = agentNoteSchema.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    });
  }

  public async writeNotes(project: Project, notes: AgentNote[]): Promise<void> {
    await mkdir(project.loopDir, { recursive: true });
    await writeFileAtomic(
      join(project.loopDir, NOTES_FILE_NAME),
      `${JSON.stringify(notes, null, 2)}\n`,
    );
  }

  public async appendLog(project: Project, line: LoopLogLine): Promise<void> {
    await mkdir(project.logsDir, { recursive: true });
    await appendFile(join(project.logsDir, LOG_FILE), `${JSON.stringify(line)}\n`, 'utf8');
  }

  public async readLog(project: Project, limit: number): Promise<LoopLogLine[]> {
    const content = await readFile(join(project.logsDir, LOG_FILE), 'utf8').catch(
      (error: unknown) => {
        if (isMissingFile(error)) return '';
        throw error;
      },
    );
    return content
      .split('\n')
      .filter(line => line.trim())
      .slice(-limit)
      .flatMap(line => {
        const parsed = logLineSchema.safeParse(safeJson(line));
        return parsed.success ? [parsed.data] : [];
      });
  }

  // Причины откатов прошлого запуска уходят в архив логов: агент читает только свежие
  public async archiveFailures(project: Project): Promise<void> {
    const { content } = await this.read(project, 'failures');
    if (!content.trim()) return;
    await mkdir(project.logsDir, { recursive: true });
    await appendFile(join(project.logsDir, FAILURES_ARCHIVE), content, 'utf8');
    await this.write(project, 'failures', '');
  }

  public iterationLogPath(project: Project, iteration: number, suffix: string): string {
    return join(project.logsDir, `${this.iterationPrefix(iteration)}${suffix}.jsonl`);
  }

  // События итерации: основная сессия, затем её починки; нумерация сквозная
  public async readIterationEvents(project: Project, iteration: number): Promise<AgentEvent[]> {
    const prefix = this.iterationPrefix(iteration);
    const names = await readdir(project.logsDir).catch((error: unknown) => {
      if (isMissingFile(error)) return [];
      throw error;
    });
    const sessions = names
      .filter(
        name =>
          name === `${prefix}.jsonl` || (name.startsWith(`${prefix}-`) && name.endsWith('.jsonl')),
      )
      .sort((a, b) => a.length - b.length || a.localeCompare(b));
    const contents = await Promise.all(
      sessions.map(name => readFile(join(project.logsDir, name), 'utf8')),
    );
    const events: AgentEvent[] = [];
    contents.forEach((content, index) => {
      if (index > 0)
        events.push({
          seq: 0,
          at: '',
          kind: 'loop',
          text: t('journal:files.fixRound', { index }),
          tool: null,
          isError: false,
        });
      events.push(...this.parseAgentLog(content));
    });
    return events.map((event, index) => ({ ...event, seq: index + 1 }));
  }

  public async length(project: Project, key: LoopFileKey): Promise<number> {
    return (await this.history(project, key)).length;
  }

  public async readSince(project: Project, key: LoopFileKey, offset: number): Promise<string> {
    const history = await this.history(project, key);
    return offset <= history.length
      ? history.slice(offset)
      : (await this.read(project, key)).content;
  }

  public async rotate(
    project: Project,
    key: MemoryKey,
    expected: string,
    cut: number,
  ): Promise<boolean> {
    const fresh = await this.read(project, key);
    if (!fresh.content.startsWith(expected)) return false;
    await mkdir(join(project.loopDir, ARCHIVE_DIR), { recursive: true });
    // Сначала архив, потом файл: сбой между шагами оставит запись дважды, но не потеряет её
    await appendFile(this.archivePath(project, key), fresh.content.slice(0, cut), 'utf8');
    const again = await this.read(project, key);
    // Агент дописал файл, пока писался архив: дописанное остаётся в хвосте
    await writeFileAtomic(this.path(project, key), again.content.slice(cut));
    return true;
  }

  public async readReviewMarks(project: Project): Promise<Record<string, string>> {
    const content = await readFile(join(project.loopDir, REVIEW_MARKS_FILE), 'utf8').catch(
      (error: unknown) => {
        if (isMissingFile(error)) return '{}';
        throw error;
      },
    );
    const parsed = z.record(z.string()).safeParse(safeJson(content));
    return parsed.success ? parsed.data : {};
  }

  public async writeReviewMarks(project: Project, marks: Record<string, string>): Promise<void> {
    await mkdir(project.loopDir, { recursive: true });
    await writeFileAtomic(
      join(project.loopDir, REVIEW_MARKS_FILE),
      `${JSON.stringify(marks, null, 2)}\n`,
    );
  }

  public archivePath(project: Project, key: MemoryKey): string {
    return join(project.loopDir, ARCHIVE_DIR, LOOP_FILE_NAMES[key]);
  }

  // Полная история журнала: архив и живой файл подряд
  private async history(project: Project, key: LoopFileKey): Promise<string> {
    const { content } = await this.read(project, key);
    if (key !== 'decisions' && key !== 'analysis') return content;
    const archived = await readFile(this.archivePath(project, key), 'utf8').catch(
      (error: unknown) => {
        if (isMissingFile(error)) return '';
        throw error;
      },
    );
    return archived + content;
  }

  private iterationPrefix(iteration: number): string {
    return `iteration-${String(iteration).padStart(3, '0')}`;
  }

  private path(project: Project, key: LoopFileKey): string {
    return join(project.loopDir, LOOP_FILE_NAMES[key]);
  }
}

function safeJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
