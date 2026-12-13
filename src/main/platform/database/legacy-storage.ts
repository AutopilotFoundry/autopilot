import { access, copyFile } from 'node:fs/promises';
import { join } from 'node:path';

// Прежние имена приложения и их базы: AI Loop, Kymo, затем AutopIlot (на Linux папка с другим регистром — другая папка).
// Берётся первая найденная, от новых к старым
const PREVIOUS_DATABASES = [
  join('AutopIlot', 'autopilot.db'),
  join('Kymo', 'kymo.db'),
  join('AI Loop', 'ai-loop.db'),
];

// При первом запуске под новым именем база прежней версии копируется вместе с журналом WAL.
// Старая папка остаётся нетронутой: к ней можно вернуться
export async function adoptPreviousDatabase(appDataDir: string, target: string): Promise<boolean> {
  if (await exists(target)) return false;
  for (const relativePath of PREVIOUS_DATABASES) {
    const previous = join(appDataDir, relativePath);
    if (!(await exists(previous))) continue;
    for (const suffix of ['', '-wal', '-shm']) {
      if (await exists(`${previous}${suffix}`))
        await copyFile(`${previous}${suffix}`, `${target}${suffix}`);
    }
    return true;
  }
  return false;
}

function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}
