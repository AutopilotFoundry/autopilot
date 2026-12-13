import type { ProjectReport, ReportRange } from '@shared/report';
import { parseBacklog } from '@shared/backlog';

import { DomainError } from '../../../shared/domain-error';
import type { Clock } from '../../../shared/clock';
import type { IterationRepositoryPort } from '../../iteration';
import type { AgentRegistryPort } from '../../loop';
import type { LoopFilesPort, Project, ProjectService } from '../../project';
import type { ReportBuilder } from '../domain/report-builder';
import type { ReportDigest } from '../domain/report-digest';
import type { ReportRangePolicy } from '../domain/report-range.policy';
import type { ReportStorePort } from './ports/report-store.port';

const RECENT_FOR_RANGE = 300;

// Отчёт по проекту: сводка из базы и файлов бесплатно; пересказ модели — по просьбе, дешёвым профилем, с кэшем
export class ReportService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly files: LoopFilesPort,
    private readonly iterations: IterationRepositoryPort,
    private readonly store: ReportStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly ranges: ReportRangePolicy,
    private readonly builder: ReportBuilder,
    private readonly digest: ReportDigest,
    private readonly clock: Clock,
  ) {}

  public async build(projectId: string, range: ReportRange): Promise<ProjectReport> {
    const project = await this.projects.get(projectId);
    const report = await this.collect(project, range);
    const model = project.maybeConfig?.models.summary.model ?? '';
    const summary = await this.store.findSummary(this.digest.hash(project.id, report, model));
    return { ...report, summary };
  }

  public async summarize(projectId: string, range: ReportRange): Promise<ProjectReport> {
    const project = await this.projects.get(projectId);
    const report = await this.collect(project, range);
    if (report.iterations === 0) throw new DomainError('report-empty', 'За этот период итераций не было: пересказывать нечего');
    const config = project.config;
    const digestText = this.digest.text(report);
    const hash = this.digest.hash(project.id, report, config.models.summary.model);
    const cached = await this.store.findSummary(hash);
    if (cached) return { ...report, summary: cached };
    const agent = this.agents.runnerFor(config.agent);
    const result = await agent.complete({
      prompt: this.digest.prompt(digestText),
      model: config.models.summary.model,
      effort: config.models.summary.effort,
      cwd: project.rootDir,
    });
    if (!result.text) throw new DomainError('report-summary-empty', `${agent.label} не ответил: проверь модель профиля «Отчёт»`);
    const summary = { text: result.text, model: config.models.summary.model, createdAt: this.clock.now().toISOString(), costUsd: result.costUsd };
    await this.store.saveSummary(project.id, hash, summary);
    return { ...report, summary };
  }

  public async markSeen(projectId: string, to: string): Promise<void> {
    await this.store.markSeen((await this.projects.get(projectId)).id, to);
  }

  private async collect(project: Project, range: ReportRange): Promise<Omit<ProjectReport, 'summary'>> {
    const now = this.clock.now();
    const [seenTo, recent, backlog] = await Promise.all([
      this.store.seenTo(project.id),
      this.iterations.list(project.id, RECENT_FOR_RANGE, null),
      this.files.read(project, 'backlog'),
    ]);
    const from = this.ranges.from(range, { now, seenTo, recent });
    const to = now.toISOString();
    const iterations = await this.iterations.between(project.id, from, to);
    // Дописанное в файлы памяти — от отметки первой итерации периода; у старых итераций отметок нет
    const marks = iterations[0]?.marks ?? null;
    const [decisions, analysis, blocked] = await Promise.all(
      (['decisions', 'analysis', 'blocked'] as const).map((key) =>
        iterations.length === 0 ? Promise.resolve('') : this.files.readSince(project, key, marks?.[key] ?? Number.MAX_SAFE_INTEGER),
      ),
    );
    const open = parseBacklog(backlog.content).filter((task) => task.mark === 'open');
    return this.builder.build({
      projectId: project.id,
      range,
      from,
      to,
      iterations: iterations.map((entry) => entry.record),
      memory: { decisions: decisions ?? '', analysis: analysis ?? '', blocked: blocked ?? '' },
      openTasks: open.length,
      nextTask: open[0]?.title ?? null,
    });
  }
}
