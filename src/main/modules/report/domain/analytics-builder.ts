import type { ProjectAnalytics, WeekStats } from '@shared/api';
import type { IterationRecord } from '@shared/loop';

import { t } from '../../../shared/i18n';

const TOP = 8;

// Аналитика проекта из истории итераций: недели, доля откатов, цена сделанной задачи, проверки, которые краснеют чаще.
// Считается в памяти: за 90 дней даже у самого активного проекта это пара тысяч записей
export class AnalyticsBuilder {
  public build(records: IterationRecord[], days: number): ProjectAnalytics {
    const finished = records.filter(record => record.outcome !== 'running');
    const committed = finished.filter(record => record.outcome === 'committed');
    const rolledBack = finished.filter(record => record.outcome === 'rolled-back');
    const cost = finished.reduce((sum, record) => sum + (record.costUsd ?? 0), 0);
    const durations = finished
      .filter(record => record.finishedAt)
      .map(
        record =>
          new Date(record.finishedAt ?? record.startedAt).getTime() -
          new Date(record.startedAt).getTime(),
      )
      .sort((a, b) => a - b);
    return {
      days,
      weeks: this.weeks(finished),
      costPerDoneTask: committed.length > 0 && cost > 0 ? cost / committed.length : null,
      medianIterationMs:
        durations.length > 0 ? (durations[Math.floor(durations.length / 2)] ?? null) : null,
      rollbackRate: finished.length > 0 ? rolledBack.length / finished.length : 0,
      failingChecks: this.top(rolledBack.map(record => this.checkOf(record.reason))).map(
        ([check, count]) => ({ check, count }),
      ),
      repos: this.top(committed.flatMap(record => record.commits.map(commit => commit.repo))).map(
        ([repo, commits]) => ({ repo, commits }),
      ),
      expensive: [...finished]
        .filter(record => (record.costUsd ?? 0) > 0)
        .sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0))
        .slice(0, 5)
        .map(record => ({
          number: record.number,
          task: record.task,
          costUsd: record.costUsd ?? 0,
        })),
      unreviewed: committed.filter(record => record.review === null).length,
    };
  }

  // Неделя с понедельника по местному времени
  private weeks(records: IterationRecord[]): WeekStats[] {
    const byWeek = new Map<string, WeekStats>();
    for (const record of records) {
      const week = this.weekStart(new Date(record.startedAt));
      const stats = byWeek.get(week) ?? {
        week,
        iterations: 0,
        committed: 0,
        rolledBack: 0,
        costUsd: 0,
      };
      stats.iterations += 1;
      if (record.outcome === 'committed') stats.committed += 1;
      if (record.outcome === 'rolled-back') stats.rolledBack += 1;
      stats.costUsd += record.costUsd ?? 0;
      byWeek.set(week, stats);
    }
    return [...byWeek.values()].sort((a, b) => a.week.localeCompare(b.week));
  }

  private weekStart(date: Date): string {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  }

  // Первая строка причины отката — «репозиторий: проверка», дальше вывод команды
  private checkOf(reason: string | null): string {
    const first = (reason ?? '').split('\n')[0] ?? '';
    const match = /^([\w.-]+: [^:(]+?)(?::| \(|$)/.exec(first.trim());
    return match?.[1]?.trim() ?? (first.trim() || t('report:noReason'));
  }

  private top(values: string[]): [string, number][] {
    const counts = new Map<string, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP);
  }
}
