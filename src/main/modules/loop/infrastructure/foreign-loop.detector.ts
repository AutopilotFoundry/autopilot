import { isAbsolute, relative } from 'node:path';

import type { ProcessRunner } from '../../../platform/process/process-runner';
import { t } from '../../../shared/i18n';
import type { ForeignLoopDetectorPort } from '../application/ports/foreign-loop-detector.port';

// Ищет запущенный старый loop.bash, рабочая папка которого внутри проекта: два цикла не должны работать вместе
export class ProcessForeignLoopDetector implements ForeignLoopDetectorPort {
  public constructor(private readonly processes: ProcessRunner) {}

  public async find(rootDir: string): Promise<string | null> {
    // loop.bash — скрипт для macOS и Linux; на Windows искать нечего
    if (process.platform === 'win32') return null;
    const list = await this.processes.run('pgrep', ['-f', 'loop\\.bash'], {
      cwd: rootDir,
      timeoutMs: 10_000,
    });
    const pids = list.output
      .split('\n')
      .map(line => line.trim())
      .filter(line => /^\d+$/.test(line));
    for (const pid of pids) {
      const cwd = await this.processes.run('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'], {
        cwd: rootDir,
        timeoutMs: 10_000,
      });
      const dir = cwd.output
        .split('\n')
        .find(line => line.startsWith('n'))
        ?.slice(1);
      if (!dir) continue;
      const rel = relative(rootDir, dir);
      if (!rel.startsWith('..') && !isAbsolute(rel))
        return t('journal:agent.foreignLoop', { pid, dir });
    }
    return null;
  }
}
