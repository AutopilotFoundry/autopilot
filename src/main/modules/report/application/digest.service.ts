import type { ProjectReport } from '@shared/report';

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
    return [`Autopilot · сводка за сутки`, '', ...sections].join('\n');
  }

  private section(name: string, report: ProjectReport): string {
    const lines = [
      `■ ${name}`,
      `${report.iterations} итер.: готово ${report.outcomes.committed}, откатов ${report.outcomes['rolled-back']}, план ${report.outcomes['backlog-updated']}${report.costUsd > 0 ? `, $${report.costUsd.toFixed(2)}` : ''}`,
    ];
    if (report.summary) {
      lines.push('', report.summary.text.replace(/\*\*/g, '').replace(/`/g, ''));
    } else {
      for (const task of report.doneTasks.slice(0, 6)) lines.push(`✓ ${task}`);
      if (report.doneTasks.length > 6) lines.push(`…и ещё ${report.doneTasks.length - 6}`);
      for (const rollback of report.rollbacks.slice(0, 3))
        lines.push(
          `✗ №${rollback.number} ${rollback.task ?? ''}: ${rollback.reason.split('\n')[0] ?? ''}`,
        );
    }
    lines.push(`Дальше: ${report.nextTask ?? 'бэклог пуст'}`, '');
    return lines.join('\n');
  }
}
