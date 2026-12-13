import type { IterationRecord } from '@shared/loop';
import type { ReportRange } from '@shared/report';

const HOUR = 3_600_000;

export interface RangeFacts {
  now: Date;
  // До какого момента человек уже смотрел отчёт
  seenTo: string | null;
  // Итерации проекта от новых к старым (достаточно последних нескольких сотен)
  recent: IterationRecord[];
}

// Начало периода отчёта. «С прошлого отчёта» без прошлого отчёта — последние сутки, чтобы первый отчёт не был простынёй
export class ReportRangePolicy {
  public from(range: ReportRange, facts: RangeFacts): string {
    const now = facts.now.getTime();
    switch (range) {
      case '24h':
        return new Date(now - 24 * HOUR).toISOString();
      case '7d':
        return new Date(now - 7 * 24 * HOUR).toISOString();
      case 'since-last':
        return facts.seenTo ?? new Date(now - 24 * HOUR).toISOString();
      case 'last-run':
        return this.lastRunStart(facts.recent) ?? new Date(now - 24 * HOUR).toISOString();
    }
  }

  // Запуск — итерации подряд в одной ветке: идём от последней назад, пока ветка та же
  private lastRunStart(recent: IterationRecord[]): string | null {
    const latest = recent[0];
    if (!latest) return null;
    let start = latest.startedAt;
    for (const record of recent) {
      if (record.branch !== latest.branch) break;
      start = record.startedAt;
    }
    return start;
  }
}
