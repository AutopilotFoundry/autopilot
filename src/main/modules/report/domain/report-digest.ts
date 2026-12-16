import { createHash } from 'node:crypto';

import type { ProjectReport } from '@shared/report';

import { t } from '../../../shared/i18n';

// Выжимка отчёта для модели. Модель видит только её — не логи и не код: пересказ стоит центы.
// Длина ограничена, хвосты списков срезаются с пометкой
const DIGEST_LIMIT = 6000;
const LIST_LIMIT = 25;

export class ReportDigest {
  public text(report: Omit<ProjectReport, 'summary'>): string {
    return t('report:period', { from: report.from, to: report.to, content: this.content(report) });
  }

  // Содержание без границ периода: от него зависит кэш, а скользящее окно с теми же итерациями даёт то же содержание
  public content(report: Omit<ProjectReport, 'summary'>): string {
    const lines: string[] = [
      t('report:iterations', {
        count: report.iterations,
        committed: report.outcomes.committed,
        plan: report.outcomes['backlog-updated'],
        rolledBack: report.outcomes['rolled-back'],
        empty: report.outcomes.empty,
        interrupted: report.outcomes.interrupted,
      }),
      t('report:work', {
        minutes: Math.round(report.workMs / 60_000),
        cost: report.costUsd.toFixed(2),
      }),
      '',
      t('report:doneTasks'),
      ...this.list(report.doneTasks),
      '',
      t('report:commits'),
      ...report.commits.flatMap(group => [
        `${group.repo}:`,
        ...this.list(group.subjects).map(line => `  ${line}`),
      ]),
      '',
      t('report:rollbacks'),
      ...this.list(
        report.rollbacks.map(rollback =>
          t('report:rollback', {
            number: rollback.number,
            task: rollback.task ?? '',
            reason: rollback.reason.split('\n')[0] ?? '',
          }),
        ),
      ),
      '',
      t('report:decisions', { text: report.decisions || '—' }),
      '',
      t('report:blocked', { text: report.blocked || '—' }),
      '',
      t('report:next', {
        task: report.nextTask ?? t('report:backlogEmpty'),
        count: report.openTasks,
      }),
    ];
    const text = lines.join('\n');
    return text.length > DIGEST_LIMIT
      ? `${text.slice(0, DIGEST_LIMIT)}${t('report:clipped')}`
      : text;
  }

  // Кэш пересказа привязан к содержанию: тот же набор итераций и записей не стоит повторного запроса
  public hash(projectId: string, report: Omit<ProjectReport, 'summary'>, model: string): string {
    return createHash('sha256')
      .update(`${projectId}\n${model}\n${this.content(report)}`)
      .digest('hex');
  }

  public prompt(digest: string): string {
    return t('report:prompt', { digest });
  }

  private list(items: string[]): string[] {
    if (items.length === 0) return ['—'];
    const shown = items.slice(0, LIST_LIMIT).map(item => `- ${item}`);
    return items.length > LIST_LIMIT
      ? [...shown, t('report:more', { count: items.length - LIST_LIMIT })]
      : shown;
  }
}
