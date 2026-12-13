import { createHash } from 'node:crypto';

import type { ProjectReport } from '@shared/report';

// Выжимка отчёта для модели. Модель видит только её — не логи и не код: пересказ стоит центы.
// Длина ограничена, хвосты списков срезаются с пометкой
const DIGEST_LIMIT = 6000;
const LIST_LIMIT = 25;

export class ReportDigest {
  public text(report: Omit<ProjectReport, 'summary'>): string {
    return `Период: ${report.from} — ${report.to}\n${this.content(report)}`;
  }

  // Содержание без границ периода: от него зависит кэш, а скользящее окно с теми же итерациями даёт то же содержание
  public content(report: Omit<ProjectReport, 'summary'>): string {
    const lines: string[] = [
      `Итераций ${report.iterations}: готово ${report.outcomes.committed}, план ${report.outcomes['backlog-updated']}, откатов ${report.outcomes['rolled-back']}, пустых ${report.outcomes.empty}, оборвано ${report.outcomes.interrupted}`,
      `Работа агента: ${Math.round(report.workMs / 60_000)} мин, расход $${report.costUsd.toFixed(2)}`,
      '',
      'Сделанные задачи:',
      ...this.list(report.doneTasks),
      '',
      'Коммиты по репозиториям:',
      ...report.commits.flatMap(group => [
        `${group.repo}:`,
        ...this.list(group.subjects).map(line => `  ${line}`),
      ]),
      '',
      'Откаты:',
      ...this.list(
        report.rollbacks.map(
          rollback =>
            `№${rollback.number} ${rollback.task ?? ''} — ${rollback.reason.split('\n')[0] ?? ''}`,
        ),
      ),
      '',
      `Решения агента:\n${report.decisions || '—'}`,
      '',
      `Заблокированные задачи:\n${report.blocked || '—'}`,
      '',
      `Дальше: ${report.nextTask ?? 'бэклог пуст'} (открытых задач ${report.openTasks})`,
    ];
    const text = lines.join('\n');
    return text.length > DIGEST_LIMIT ? `${text.slice(0, DIGEST_LIMIT)}\n…выжимка обрезана` : text;
  }

  // Кэш пересказа привязан к содержанию: тот же набор итераций и записей не стоит повторного запроса
  public hash(projectId: string, report: Omit<ProjectReport, 'summary'>, model: string): string {
    return createHash('sha256')
      .update(`${projectId}\n${model}\n${this.content(report)}`)
      .digest('hex');
  }

  public prompt(digest: string): string {
    return `Ты пишешь утреннюю сводку для разработчика о том, что автономный агент сделал в его проекте за период.
Ниже выжимка из журнала цикла. Не используй инструменты и ничего не выдумывай сверх выжимки.

Ответь по-русски, коротко, в таком виде:
Итог: одно-два предложения о главном.
Сделано: до 6 пунктов, сгруппируй мелкие коммиты в смысловые изменения.
Проблемы: откаты и заблокированные задачи с причиной, если есть.
Проверить человеку: что стоит посмотреть руками (ветки, решения агента, рискованные изменения).

Выжимка:
${digest}`;
  }

  private list(items: string[]): string[] {
    if (items.length === 0) return ['—'];
    const shown = items.slice(0, LIST_LIMIT).map(item => `- ${item}`);
    return items.length > LIST_LIMIT ? [...shown, `- …и ещё ${items.length - LIST_LIMIT}`] : shown;
  }
}
