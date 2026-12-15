import { randomUUID } from 'node:crypto';

import type { IterationRecord } from '@shared/loop';

// Разбор loop.log старого цикла в историю итераций. Строки журнала несут только время; дата берётся
// у лога итерации (его время изменения — конец сессии агента), итог — по строкам после начала итерации
export class LegacyJournalParser {
  public parse(log: string, logDates: Map<number, Date>, projectId: string): IterationRecord[] {
    const records: IterationRecord[] = [];
    let branch: string | null = null;
    let current: IterationRecord | null = null;
    let lastTime: string | null = null;

    const close = (): void => {
      if (!current) return;
      if (current.outcome === 'running') {
        current.outcome = 'interrupted';
        current.reason =
          'Итог в журнале старого цикла не найден: итерация шла во время переноса или скрипт был остановлен';
      }
      current.finishedAt = lastTime ? this.after(current.startedAt, lastTime) : current.startedAt;
      records.push(current);
      current = null;
    };

    for (const line of log.split('\n')) {
      const match = /^\[(\d{2}:\d{2}:\d{2})\] (.*)$/.exec(line);
      if (!match?.[1] || match[2] === undefined) continue;
      const [, time, text] = match;
      const branchMatch = /^ветка (\S+) во всех/.exec(text);
      if (branchMatch?.[1]) branch = branchMatch[1];
      const start = /^итерация (\d+) →/.exec(text);
      if (start?.[1]) {
        close();
        const number = Number(start[1]);
        const logDate = logDates.get(number);
        if (logDate)
          current = this.started(projectId, number, branch, this.atOrBefore(logDate, time));
      } else if (current) {
        this.apply(current, text);
      }
      lastTime = time;
    }
    close();
    // Первые запуски старого цикла начинали нумерацию заново: остаётся последняя итерация с каждым номером,
    // её лог и лежит на диске
    return [...new Map(records.map(record => [record.number, record])).values()].sort(
      (a, b) => a.number - b.number,
    );
  }

  private started(
    projectId: string,
    number: number,
    branch: string | null,
    startedAt: string,
  ): IterationRecord {
    return {
      id: randomUUID(),
      projectId,
      number,
      kind: 'task',
      work: null,
      task: null,
      model: 'opus',
      effort: 'low',
      branch,
      startedAt,
      finishedAt: null,
      outcome: 'running',
      fixAttempts: 0,
      commits: [],
      reason: null,
      failedBranch: null,
      costUsd: null,
      turns: null,
      usage: null,
      review: null,
      agent: 'claude',
    };
  }

  // Строки после начала итерации: модель, починки, итог и ветка откатенных коммитов
  private apply(record: IterationRecord, text: string): void {
    const model = /^task: модель (\S+), усилие (\w+)/.exec(text);
    if (model?.[1] && model[2]) {
      record.model = model[1];
      record.effort = model[2];
    }
    if (text.startsWith('проверка красная, починка')) record.fixAttempts += 1;
    const done = /^готово, коммиты в: (.*)$/.exec(text);
    if (done?.[1] !== undefined) {
      record.outcome = 'committed';
      // Старый журнал помнит только репозитории с коммитами, без хешей
      record.commits = done[1]
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(repo => ({ repo, sha: '', subject: 'коммиты старого цикла' }));
    }
    if (text.startsWith('бэклог обновлён')) {
      record.outcome = 'backlog-updated';
      record.kind = 'plan';
    }
    const failed = /^откат: (.*)$/.exec(text);
    if (failed) {
      record.outcome = 'rolled-back';
      record.reason = failed[1] ?? null;
    }
    const failedBranch = /коммиты откатенной итерации в ветке (\S+)/.exec(text);
    if (failedBranch?.[1]) record.failedBranch = failedBranch[1];
    if (text.startsWith('итерация без результата')) record.outcome = 'empty';
  }

  // Начало итерации не позже последней записи её лога: иначе строка с предыдущих суток
  private atOrBefore(logDate: Date, time: string): string {
    const result = this.withTime(logDate, time);
    if (result.getTime() > logDate.getTime()) result.setDate(result.getDate() - 1);
    return result.toISOString();
  }

  // Конец итерации — ближайшее такое время после начала: проверки идут уже после последней записи лога
  private after(startIso: string, time: string): string {
    const start = new Date(startIso);
    const result = this.withTime(start, time);
    if (result.getTime() < start.getTime()) result.setDate(result.getDate() + 1);
    return result.toISOString();
  }

  private withTime(date: Date, time: string): Date {
    const [hours = 0, minutes = 0, seconds = 0] = time.split(':').map(Number);
    const result = new Date(date);
    result.setHours(hours, minutes, seconds, 0);
    return result;
  }
}
