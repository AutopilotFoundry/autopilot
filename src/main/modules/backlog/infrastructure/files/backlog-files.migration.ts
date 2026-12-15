import { readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';

import { isMissingFile } from '../../../../platform/files/atomic-write';
import type { BacklogService } from '../../application/backlog.service';

// Файлы бэклога, которые вели прежние версии: backlog.md, done.md и blocked.md в папке цикла
const FILES = { backlog: 'backlog.md', done: 'done.md', blocked: 'blocked.md' } as const;
// После переноса файл остаётся рядом под этим суффиксом: история не теряется, а агент его не видит как бэклог
const IMPORTED_SUFFIX = '.imported';

// Разовый перенос бэклога из файлов в базу при старте приложения: задачи переносятся в пустой бэклог проекта,
// файлы переименовываются. Повторный старт ничего не делает — файлов под старыми именами больше нет
export class BacklogFilesMigration {
  public constructor(private readonly backlog: BacklogService) {}

  public async run(project: { id: string; loopDir: string }, now: string): Promise<boolean> {
    const contents = await Promise.all(
      Object.values(FILES).map(name => this.read(join(project.loopDir, name))),
    );
    if (contents.every(content => content === null)) return false;
    const [backlog, done, blocked] = contents.map(content => content ?? '');
    await this.backlog.importFiles(
      project.id,
      { backlog: backlog ?? '', done: done ?? '', blocked: blocked ?? '' },
      now,
    );
    for (const [index, name] of Object.values(FILES).entries()) {
      if (contents[index] === null) continue;
      const path = join(project.loopDir, name);
      await rename(path, `${path}${IMPORTED_SUFFIX}`);
    }
    return true;
  }

  private async read(path: string): Promise<string | null> {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  }
}
