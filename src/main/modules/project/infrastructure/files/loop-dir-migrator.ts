import { access, readdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';

import { writeFileAtomic } from '../../../../platform/files/atomic-write';
import type { GitClient } from '../../../../platform/git/git.client';
import { LEGACY_LOOP_DIR_NAME, LOOP_DIR_NAME } from '../../domain/project.entity';

// Папка цикла называлась .ai-loop. При первом обращении к проекту она переименовывается в .autopilot,
// пути в её промптах и заметках переписываются, а новая папка скрывается от git, как прежняя.
// Если цикл этого проекта работает в старой версии приложения, переименование подождёт: папку держит чужой процесс
export class LoopDirMigrator {
  private readonly done = new Set<string>();

  public constructor(private readonly git: GitClient) {}

  public async adopt(rootDir: string): Promise<void> {
    if (this.done.has(rootDir)) return;
    const legacy = join(rootDir, LEGACY_LOOP_DIR_NAME);
    const current = join(rootDir, LOOP_DIR_NAME);
    if (!(await exists(legacy)) || (await exists(current))) {
      this.done.add(rootDir);
      return;
    }
    try {
      await rename(legacy, current);
    } catch (error) {
      console.warn(
        `[loop-dir] ${legacy} не переименована:`,
        error instanceof Error ? error.message : error,
      );
      return;
    }
    this.done.add(rootDir);
    await this.rewritePaths(current);
    if (await this.git.isRepo(rootDir))
      await this.git.excludeLocally(current).catch(() => undefined);
  }

  // Промпты и файлы памяти ссылаются на папку по имени: агент должен читать новые пути
  private async rewritePaths(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    const pattern = new RegExp(`${LEGACY_LOOP_DIR_NAME.replace('.', '\\.')}/`, 'g');
    for (const entry of entries) {
      if (!entry.isFile() || !/\.(md|json)$/.test(entry.name)) continue;
      const path = join(dir, entry.name);
      const text = await readFile(path, 'utf8');
      if (pattern.test(text))
        await writeFileAtomic(path, text.replace(pattern, `${LOOP_DIR_NAME}/`));
      pattern.lastIndex = 0;
    }
  }
}

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
