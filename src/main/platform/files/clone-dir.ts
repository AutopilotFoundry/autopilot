import { cp } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { ProcessRunner } from '../process/process-runner';

const CLONE_TIMEOUT_MS = 10 * 60_000;

// Копия папки с клонированием файлов, где система его умеет: на macOS (APFS) cp -c, на Linux (btrfs, xfs) cp
// --reflink=auto — почти мгновенно и почти без места на диске, пока файлы не меняются. Символические ссылки
// копируются как есть: относительная ссылка в копии указывает на соседа копии. Не вышло клонировать — обычная копия
export async function cloneDir(processes: ProcessRunner, from: string, to: string): Promise<void> {
  const args =
    process.platform === 'darwin'
      ? ['-cR', from, to]
      : process.platform === 'linux'
        ? ['-R', '--reflink=auto', from, to]
        : null;
  if (args) {
    const result = await processes.run('cp', args, {
      cwd: dirname(to),
      timeoutMs: CLONE_TIMEOUT_MS,
    });
    if (result.code === 0) return;
  }
  await cp(from, to, { recursive: true, verbatimSymlinks: true, force: true });
}
