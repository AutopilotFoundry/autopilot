import type { DataSource } from 'typeorm';

import type { Clock } from '../../shared/clock';
import type { EventBus } from '../../shared/event-bus';
import type { BacklogModule } from '../backlog';
import type { IterationModule } from '../iteration';
import type { AgentCompletionService } from '../loop';
import type { ProjectModule } from '../project';

import { DigestService } from './application/digest.service';
import { InsightsService } from './application/insights.service';
import { MemoryCompactor } from './application/memory-compactor';
import { ReportService } from './application/report.service';
import { AnalyticsBuilder } from './domain/analytics-builder';
import { MemoryRotationPolicy } from './domain/memory-rotation.policy';
import { ReportBuilder } from './domain/report-builder';
import { ReportDigest } from './domain/report-digest';
import { ReportRangePolicy } from './domain/report-range.policy';
import { ReportStoreRepository } from './infrastructure/report-store.repository';

export interface ReportModuleDeps {
  dataSource: DataSource;
  projects: ProjectModule;
  iterations: IterationModule;
  backlog: BacklogModule;
  completions: AgentCompletionService;
  clock: Clock;
  bus: EventBus;
}

export function createReportModule(deps: ReportModuleDeps) {
  const service = new ReportService(
    deps.projects.service,
    deps.projects.files,
    deps.iterations.repository,
    deps.backlog.service,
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
    deps.projects.files,
    new AnalyticsBuilder(),
    new MemoryRotationPolicy(),
    deps.clock,
  );
  const compactor = new MemoryCompactor(
    deps.projects.service,
    deps.projects.files,
    insights,
    deps.bus,
    deps.clock,
  );
  return {
    service,
    insights,
    compactor,
    digest: new DigestService(deps.projects.service, service),
  };
}

export type ReportModule = ReturnType<typeof createReportModule>;
