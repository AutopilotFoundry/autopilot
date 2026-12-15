import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { writeFileAtomic } from '../../../platform/files/atomic-write';
import { CONFIG_FILE_NAME, LOOP_FILE_NAMES, NOTES_FILE_NAME } from '../../project';
import type { Project } from '../../project';

// Файлы, которые меняет только человек: конфигурация с проверками, промпты и очередь указаний агенту.
// Агент, которому мешает проверка, иначе мог бы ослабить её для следующих итераций
const PROTECTED = [
  CONFIG_FILE_NAME,
  LOOP_FILE_NAMES.prompt,
  LOOP_FILE_NAMES.fixPrompt,
  NOTES_FILE_NAME,
];

// Снимок защищённых файлов на время одной сессии агента
export class ProtectedFilesSnapshot {
  private constructor(private readonly contents: Map<string, string | null>) {}

  public static async take(project: Project): Promise<ProtectedFilesSnapshot> {
    const contents = new Map<string, string | null>();
    for (const name of PROTECTED) {
      const path = join(project.loopDir, name);
      contents.set(path, await readOrNull(path));
    }
    return new ProtectedFilesSnapshot(contents);
  }

  // Человек сохранил файл через приложение во время сессии: его версия становится законной
  public async accept(project: Project, name: string): Promise<void> {
    const path = join(project.loopDir, name);
    if (this.contents.has(path)) this.contents.set(path, await readOrNull(path));
  }

  // Возвращает имена файлов, которые изменила сессия и которые вернулись к снимку
  public async restore(): Promise<string[]> {
    const restored: string[] = [];
    for (const [path, before] of this.contents) {
      const now = await readOrNull(path);
      if (now === before) continue;
      // Файла не было до сессии — созданный агентом убирается
      if (before === null) await rm(path, { force: true });
      else await writeFileAtomic(path, before);
      restored.push(path.split('/').at(-1) ?? path);
    }
    return restored;
  }
}

function readOrNull(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch(() => null);
}
