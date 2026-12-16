import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import type { LegacySource, LegacySourcePort } from '../application/ports/legacy-source.port';

const TEXT_FILES = [
  'loop.bash',
  'model.conf',
  'prompt.md',
  'fix-prompt.md',
  'backlog.md',
  'done.md',
  'blocked.md',
  'decisions.md',
  'analysis.md',
  'failures.md',
  'logs/loop.log',
];

// Чтение папки старого цикла без изменений: импорт только копирует
export class LegacySourceReader implements LegacySourcePort {
  public async read(dir: string): Promise<LegacySource> {
    const texts: Record<string, string> = {};
    await Promise.all(
      TEXT_FILES.map(async name => {
        try {
          texts[name] = await readFile(join(dir, name), 'utf8');
        } catch {
          // Необязательный файл старого цикла отсутствует
        }
      }),
    );
    if (texts['loop.bash'] === undefined)
      throw new DomainError('legacy-missing', t('errors:legacyMissing', { dir }));
    let names: string[];
    try {
      names = await readdir(join(dir, 'logs'));
    } catch {
      names = [];
    }
    const logs = await Promise.all(
      names.flatMap(name => {
        const match = /^iteration-(\d+)\.log$/.exec(name);
        if (!match?.[1]) return [];
        const number = Number(match[1]);
        return [stat(join(dir, 'logs', name)).then(info => ({ number, mtimeMs: info.mtimeMs }))];
      }),
    );
    return { dir, texts, iterationLogs: logs.sort((a, b) => a.number - b.number) };
  }
}
