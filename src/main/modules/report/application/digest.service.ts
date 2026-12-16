import type { ProjectReport } from '@shared/report';

import { t } from '../../../shared/i18n';
import type { ProjectService } from '../../project';

import type { ReportService } from './report.service';

// Ежедневная сводка по всем проектам за сутки. Без пересказа — бесплатно; с пересказом каждый проект
// с итерациями стоит одного короткого запроса дешёвой модели (и берётся из кэша, если уже пересказан)
export class DigestService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly reports: ReportService,
  ) {}

  public async compose(withSummary: boolean): Promise<string | null> {
    const projects = await this.projects.list();
    const sections: string[] = [];
    for (const project of projects) {
      if (!project.maybeConfig) continue;
      const report = withSummary
        ? await this.reports
            .summarize(project.id, '24h')
            .catch(() => this.reports.build(project.id, '24h'))
        : await this.reports.build(project.id, '24h');
      if (report.iterations === 0) continue;
      sections.push(this.section(project.name, report));
    }
    if (sections.length === 0) return null;
    return [t('report:daily.title'), '', ...sections].join('\n');
  }

  private section(name: string, report: ProjectReport): string {
    const lines = [
      `■ ${name}`,
      t(report.costUsd > 0 ? 'report:daily.lineCost' : 'report:daily.line', {
        count: report.iterations,
        committed: report.outcomes.committed,
        rolledBack: report.outcomes['rolled-back'],
        plan: report.outcomes['backlog-updated'],
        cost: report.costUsd.toFixed(2),
      }),
    ];
    if (report.summary) {
      lines.push('', report.summary.text.replace(/\*\*/g, '').replace(/`/g, ''));
    } else {
      for (const task of report.doneTasks.slice(0, 6)) lines.push(`✓ ${task}`);
      if (report.doneTasks.length > 6)
        lines.push(t('report:daily.more', { count: report.doneTasks.length - 6 }));
      for (const rollback of report.rollbacks.slice(0, 3))
        lines.push(
          t('report:daily.rollback', {
            number: rollback.number,
            task: rollback.task ?? '',
            reason: rollback.reason.split('\n')[0] ?? '',
          }),
        );
    }
    lines.push(t('report:daily.next', { task: report.nextTask ?? t('report:backlogEmpty') }), '');
    return lines.join('\n');
  }
}
