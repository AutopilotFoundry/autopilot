import type { DataSource } from 'typeorm';

import type { Clock } from '../../shared/clock';
import type { IterationModule } from '../iteration';
import type { AgentCompletionService } from '../loop';
import type { ProjectModule } from '../project';

import { DigestService } from './application/digest.service';
import { InsightsService } from './application/insights.service';
import { ReportService } from './application/report.service';
import { AnalyticsBuilder } from './domain/analytics-builder';
import { ReportBuilder } from './domain/report-builder';
import { ReportDigest } from './domain/report-digest';
import { ReportRangePolicy } from './domain/report-range.policy';
import { ReportStoreRepository } from './infrastructure/report-store.repository';

export interface ReportModuleDeps {
  dataSource: DataSource;
  projects: ProjectModule;
  iterations: IterationModule;
  completions: AgentCompletionService;
  clock: Clock;
}

export function createReportModule(deps: ReportModuleDeps) {
  const service = new ReportService(
    deps.projects.service,
    deps.projects.files,
    deps.iterations.repository,
    new ReportStoreRepository(deps.dataSource),
    deps.completions,
    new ReportRangePolicy(),
    new ReportBuilder(),
    new ReportDigest(),
    deps.clock,
  );
  const insights = new InsightsService(
    deps.projects.service,
    deps.iterations.repository,
    deps.completions,
    new AnalyticsBuilder(),
    deps.clock,
  );
  return { service, insights, digest: new DigestService(deps.projects.service, service) };
}

export type ReportModule = ReturnType<typeof createReportModule>;
