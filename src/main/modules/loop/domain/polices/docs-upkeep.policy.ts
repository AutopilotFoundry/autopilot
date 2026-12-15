import type { IterationRecord } from '@shared/loop';

// Больше коммитов на репозиторий агенту не нужно: дальше он сверяет по коду, а не по заголовкам
const MAX_COMMITS = 40;

// Что изменилось в одном репозитории после прошлой сверки документации: последние коммиты и сколько их было ещё
export interface DocsChange {
  repo: string;
  commits: string[];
  more: number;
}

// Когда сверять документацию проекта с кодом: своей итерацией раз в N задач с коммитами после прошлой сверки, чтобы
// документ не отставал и не съедал токены каждой сессии. recent — недавние итерации от новых к старым
export class DocsUpkeepPolicy {
  public isDue(recent: IterationRecord[], everyIterations: number): boolean {
    return everyIterations > 0 && this.sinceUpkeep(recent).length >= everyIterations;
  }

  // Коммиты задач после прошлой сверки по репозиториям: агент сверяет документацию там, где менялся код
  public changes(recent: IterationRecord[]): DocsChange[] {
    const byRepo = new Map<string, string[]>();
    for (const record of this.sinceUpkeep(recent).toReversed()) {
      for (const commit of record.commits) {
        byRepo.set(commit.repo, [...(byRepo.get(commit.repo) ?? []), commit.subject]);
      }
    }
    return [...byRepo].map(([repo, commits]) => ({
      repo,
      commits: commits.slice(-MAX_COMMITS),
      more: Math.max(0, commits.length - MAX_COMMITS),
    }));
  }

  private sinceUpkeep(recent: IterationRecord[]): IterationRecord[] {
    const index = recent.findIndex(record => record.kind === 'docs');
    return (index === -1 ? recent : recent.slice(0, index)).filter(
      record =>
        record.kind === 'task' && record.outcome === 'committed' && record.commits.length > 0,
    );
  }
}
