import type { IterationOutcome, IterationRecord } from '@shared/loop';
import type { ProjectReport, ReportCommitGroup, ReportRange, ReportRollback } from '@shared/report';

export interface ReportInput {
  projectId: string;
  range: ReportRange;
  from: string;
  to: string;
  iterations: IterationRecord[];
  memory: { decisions: string; analysis: string; blocked: string };
  openTasks: number;
  nextTask: string | null;
}

// Текст из файлов памяти цикла ограничен: отчёт — сводка, а не копия файла
const MEMORY_LIMIT = 6000;

// Сводка периода из итераций и дописанного в файлы памяти. Без модели и без токенов
export class ReportBuilder {
  public build(input: ReportInput): Omit<ProjectReport, 'summary'> {
    const outcomes: Record<IterationOutcome, number> = {
      running: 0,
      committed: 0,
      'backlog-updated': 0,
      empty: 0,
      'rolled-back': 0,
      interrupted: 0,
    };
    let workMs = 0;
    let costUsd = 0;
    const commits = new Map<string, string[]>();
    const doneTasks: string[] = [];
    const rollbacks: ReportRollback[] = [];
    const branches = new Set<string>();

    for (const record of input.iterations) {
      outcomes[record.outcome] += 1;
      costUsd += record.costUsd ?? 0;
      if (record.finishedAt)
        workMs += new Date(record.finishedAt).getTime() - new Date(record.startedAt).getTime();
      if (record.branch) branches.add(record.branch);
      if (record.outcome === 'committed' && record.task) doneTasks.push(record.task);
      for (const commit of record.commits) {
        const subjects = commits.get(commit.repo) ?? [];
        if (commit.subject) subjects.push(commit.subject);
        commits.set(commit.repo, subjects);
      }
      if (record.outcome === 'rolled-back') {
        rollbacks.push({
          number: record.number,
          task: record.task,
          reason: (record.reason ?? '').split('\n').slice(0, 3).join('\n'),
          failedBranch: record.failedBranch,
        });
        if (record.failedBranch) branches.add(record.failedBranch);
      }
    }

    const commitGroups: ReportCommitGroup[] = [...commits.entries()]
      .map(([repo, subjects]) => ({ repo, subjects }))
      .sort((a, b) => b.subjects.length - a.subjects.length);

    return {
      projectId: input.projectId,
      range: input.range,
      from: input.from,
      to: input.to,
      iterations: input.iterations.length,
      outcomes,
      workMs,
      costUsd,
      doneTasks,
      commits: commitGroups,
      rollbacks,
      branches: [...branches],
      decisions: tail(input.memory.decisions),
      analysis: tail(input.memory.analysis),
      blocked: tail(input.memory.blocked),
      openTasks: input.openTasks,
      nextTask: input.nextTask,
    };
  }
}

function tail(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > MEMORY_LIMIT ? `…${trimmed.slice(-MEMORY_LIMIT)}` : trimmed;
}
