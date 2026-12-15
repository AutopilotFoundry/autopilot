import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { IS_WINDOWS } from './shell-environment';

// Команда autopilot для сессий агента: обёртка в своей папке запускает bin/autopilot.mjs приложения его же
// исполняемым файлом в режиме Node, поэтому на машине не нужен ни Node, ни установленный глобально CLI.
// Папка встаёт в начало PATH только сессиям цикла. null — обёртку записать не удалось, команды бэклога недоступны
export async function installAgentCli(
  dir: string,
  runtime: string,
  script: string,
): Promise<string | null> {
  try {
    await mkdir(dir, { recursive: true });
    if (IS_WINDOWS) {
      await writeFile(
        join(dir, 'autopilot.cmd'),
        `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${runtime}" "${script}" %*\r\n`,
      );
    } else {
      const path = join(dir, 'autopilot');
      await writeFile(
        path,
        `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${runtime}" "${script}" "$@"\n`,
      );
      await chmod(path, 0o755);
    }
    return dir;
  } catch (error) {
    console.error('[agent-cli]', error);
    return null;
  }
}
