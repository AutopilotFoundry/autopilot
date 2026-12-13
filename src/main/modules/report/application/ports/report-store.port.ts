import type { ReportSummary } from '@shared/report';

export interface ReportStorePort {
  seenTo(projectId: string): Promise<string | null>;
  markSeen(projectId: string, to: string): Promise<void>;
  findSummary(digestHash: string): Promise<ReportSummary | null>;
  saveSummary(projectId: string, digestHash: string, summary: ReportSummary): Promise<void>;
}
