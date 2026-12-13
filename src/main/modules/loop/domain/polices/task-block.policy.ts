import type { IterationRecord } from '@shared/loop';

// Задача блокируется, если последние N итераций над ней подряд закончились откатом.
// Итерации идут от новых к старым; другая задача или другой итог прерывают серию
export class TaskBlockPolicy {
  public shouldBlock(task: string | null, recent: IterationRecord[], limit: number): boolean {
    if (!task || limit <= 0) return false;
    let streak = 0;
    for (const record of recent) {
      if (record.task !== task || record.outcome !== 'rolled-back') break;
      streak += 1;
      if (streak >= limit) return true;
    }
    return false;
  }

  // Строка задачи в бэклоге становится «- [!]» с причиной; цикл при архивации перенесёт её в blocked.md
  public markBlocked(backlog: string, task: string, reason: string): string {
    const lines = backlog.split('\n');
    const index = lines.findIndex((line) => /^- \[ \]/.test(line) && line.includes(task));
    if (index === -1) return backlog;
    lines[index] = `${(lines[index] ?? '').replace('- [ ]', '- [!]')} (${reason})`;
    return lines.join('\n');
  }
}
