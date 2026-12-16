import type { ProcessRunner } from '../process/process-runner';
import { IS_WINDOWS } from '../process/shell-environment';

const LSOF_TIMEOUT_MS = 5_000;

// Процессы, которые слушают порт, с рабочей папкой каждого (lsof на macOS и Linux). На Windows — пусто:
// там нет lsof, порт освобождается вместе с остановкой агента
export async function portListeners(
  processes: ProcessRunner,
  port: number,
): Promise<{ pid: number; cwd: string | null }[]> {
  if (IS_WINDOWS) return [];
  const found = await processes.run('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], {
    cwd: '/',
    timeoutMs: LSOF_TIMEOUT_MS,
  });
  const pids = [...new Set(found.output.split('\n').map(line => Number(line.trim())))].filter(
    pid => Number.isInteger(pid) && pid > 0,
  );
  return Promise.all(pids.map(async pid => ({ pid, cwd: await processCwd(processes, pid) })));
}

async function processCwd(processes: ProcessRunner, pid: number): Promise<string | null> {
  const result = await processes.run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn'], {
    cwd: '/',
    timeoutMs: LSOF_TIMEOUT_MS,
  });
  const line = result.output.split('\n').find(entry => entry.startsWith('n'));
  return line ? line.slice(1) : null;
}
