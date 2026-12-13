import { execFileSync, spawnSync } from 'node:child_process';

import { IS_WINDOWS } from './shell-environment';

// Остановка процесса вместе со всеми потомками (npx, tsc, node, сам агент).
// На macOS и Linux процесс запускается лидером своей группы, сигнал уходит всей группе;
// на Windows групп нет, дерево процессов убирает taskkill /T
export function terminateTree(pid: number, force: boolean): boolean {
  if (IS_WINDOWS) {
    const args = ['/pid', String(pid), '/T', ...(force ? ['/F'] : [])];
    return spawnSync('taskkill', args, { windowsHide: true }).status === 0;
  }
  try {
    process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM');
    return true;
  } catch {
    // Группа уже завершилась
    return false;
  }
}

// Команда живого процесса или null. Нужна, чтобы не тронуть чужой процесс, получивший тот же pid
export function processCommand(pid: number): string | null {
  try {
    if (IS_WINDOWS) {
      const output = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        timeout: 5_000,
        windowsHide: true,
      });
      const name = /^"([^"]+)"/.exec(output.trim())?.[1];
      return name ?? null;
    }
    const command = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], {
      encoding: 'utf8',
      timeout: 5_000,
    }).trim();
    return command || null;
  } catch {
    return null;
  }
}
