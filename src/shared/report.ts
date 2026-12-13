import { z } from 'zod';

import type { IterationOutcome } from './loop';

// Период отчёта: что нового с прошлого отчёта, последний запуск цикла или скользящее окно
export const REPORT_RANGES = ['since-last', 'last-run', '24h', '7d'] as const;
export const reportRangeSchema = z.enum(REPORT_RANGES);
export type ReportRange = z.infer<typeof reportRangeSchema>;

export interface ReportCommitGroup {
  repo: string;
  subjects: string[];
}

export interface ReportRollback {
  number: number;
  task: string | null;
  reason: string;
  failedBranch: string | null;
}

export interface ProjectReport {
  projectId: string;
  range: ReportRange;
  from: string;
  to: string;
  iterations: number;
  outcomes: Record<IterationOutcome, number>;
  // Время, когда агент работал, без пауз
  workMs: number;
  costUsd: number;
  doneTasks: string[];
  commits: ReportCommitGroup[];
  rollbacks: ReportRollback[];
  branches: string[];
  // Что агент дописал в файлы памяти цикла за период
  decisions: string;
  analysis: string;
  blocked: string;
  openTasks: number;
  nextTask: string | null;
  // Пересказ модели, если его уже просили для этого же содержимого
  summary: ReportSummary | null;
}

export interface ReportSummary {
  text: string;
  model: string;
  createdAt: string;
  costUsd: number | null;
}
