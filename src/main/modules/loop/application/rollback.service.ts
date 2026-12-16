import type { GitClient } from '../../../platform/git/git.client';
import type { ProcessRunner } from '../../../platform/process/process-runner';
import { t } from '../../../shared/i18n';
import type { BranchPolicy } from '../domain/polices/branch.policy';

import type { RepoHead } from './verification.service';

const REBUILD_TIMEOUT_MS = 20 * 60_000;

export interface RollbackReport {
  failedBranch: string | null;
  notes: string[];
}

// Откат итерации ничего не теряет: коммиты остаются в ветке <ветка>-failed-<N>, правки — в git stash
export class RollbackService {
  public constructor(
    private readonly git: GitClient,
    private readonly processes: ProcessRunner,
    private readonly branches: BranchPolicy,
  ) {}

  // label отличает откаты одной итерации (поправки с откатом): ветка каждого своя и не затирает прежнюю
  public async rollback(
    heads: RepoHead[],
    branch: string | null,
    iteration: number,
    label: string | null = null,
  ): Promise<RollbackReport> {
    const notes: string[] = [];
    let failedBranch: string | null = null;
    for (const entry of heads) {
      if ((await this.git.head(entry.dir)) !== entry.head) {
        const base = branch ?? (await this.git.currentBranch(entry.dir)) ?? 'detached';
        failedBranch = `${this.branches.failedBranch(base, iteration)}${label ? `-${label}` : ''}`;
        await this.git.pointBranchAtHead(entry.dir, failedBranch);
        notes.push(
          t('journal:rollback.failedBranch', { repo: entry.repo.name, branch: failedBranch }),
        );
      }
      if ((await this.git.dirtyFiles(entry.dir)).length > 0) {
        await this.git.stash(
          entry.dir,
          label
            ? t('journal:rollback.stashMessageLabeled', { number: iteration, label })
            : t('journal:rollback.stashMessage', { number: iteration }),
        );
        notes.push(t('journal:rollback.stashed', { repo: entry.repo.name }));
      }
      await this.git.resetHard(entry.dir, entry.head);
    }
    // Сборка библиотек не в git и откатом не возвращается: пересборка, чтобы потребители не видели откатенные типы
    for (const entry of heads) {
      const command = entry.repo.rebuildCommand;
      if (entry.repo.kind !== 'lib' || !command) continue;
      const result = await this.processes.shell(command, {
        cwd: entry.dir,
        timeoutMs: REBUILD_TIMEOUT_MS,
      });
      if (result.code !== 0)
        notes.push(t('journal:rollback.rebuildFailed', { repo: entry.repo.name }));
    }
    return { failedBranch, notes };
  }

  // Правки, оставленные жёстким стопом, уходят в stash по просьбе человека
  public async stashDirty(heads: RepoHead[], message: string): Promise<string[]> {
    const stashed: string[] = [];
    for (const entry of heads) {
      if ((await this.git.dirtyFiles(entry.dir)).length === 0) continue;
      await this.git.stash(entry.dir, message);
      stashed.push(entry.repo.name);
    }
    return stashed;
  }
}
