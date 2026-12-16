import type { IterationRecord } from '@shared/loop';

import type { GitClient } from '../../../platform/git/git.client';
import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import type { BacklogService } from '../../backlog';
import type { IterationRepositoryPort } from '../../iteration';
import type { Project, ProjectService } from '../../project';

import type { LoopSupervisor } from './loop-supervisor';

export type ReviewAction = 'accepted' | 'changes' | 'reverted' | 'resume-failed';

const PATCH_LIMIT = 300_000;

// Ревью итерации не держит цикл. Решение становится отметкой или задачей агенту в начало бэклога;
// отмена коммитов делается git revert сразу, только когда цикл стоит и рабочие папки свободны
export class ReviewService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly iterations: IterationRepositoryPort,
    private readonly git: GitClient,
    private readonly loops: () => LoopSupervisor,
    private readonly clock: Clock,
    private readonly backlog: BacklogService,
  ) {}

  public async patch(
    iterationId: string,
    sha: string,
  ): Promise<{ patch: string; truncated: boolean }> {
    const { project, record } = await this.load(iterationId);
    const commit = record.commits.find(item => item.sha === sha);
    if (!commit) throw new DomainError('commit-unknown', t('errors:commitUnknown'));
    return this.git.patch(this.repoDir(project, commit.repo), sha, PATCH_LIMIT);
  }

  public async review(
    iterationId: string,
    action: ReviewAction,
    comment: string | null,
  ): Promise<{ record: IterationRecord; note: string }> {
    const { project, record } = await this.load(iterationId);
    if (record.outcome === 'running')
      throw new DomainError('iteration-running', t('errors:iterationRunning'));
    const title = record.task ?? t('journal:review.iterationTitle', { number: record.number });
    const commits = record.commits.filter(commit => commit.sha);
    const commitList = commits.map(commit => `${commit.repo} ${commit.sha.slice(0, 8)}`).join(', ');
    let note: string;
    switch (action) {
      case 'accepted':
        note = t('journal:review.accepted');
        break;
      case 'changes':
        await this.prependTask(
          project,
          t('agent:review.rework', {
            number: record.number,
            title,
            comment: comment ?? t('agent:review.seeReview'),
            commits: commitList ? t('agent:review.commits', { commits: commitList }) : '',
          }),
        );
        note = t('journal:review.reworkQueued');
        break;
      case 'resume-failed': {
        if (record.outcome !== 'rolled-back' || !record.failedBranch)
          throw new DomainError('review-not-failed', t('errors:reviewNotFailed'));
        const reason = (record.reason ?? '').split('\n')[0] ?? '';
        await this.prependTask(
          project,
          t('agent:review.finish', {
            number: record.number,
            title,
            branch: record.failedBranch,
            reason,
            comment: comment ? `. ${comment}` : '',
          }),
        );
        note = t('journal:review.finishQueued');
        break;
      }
      case 'reverted':
        note = await this.revert(project, record, commits, comment);
        break;
    }
    const updated = await this.iterations.setReview(record.id, {
      decision: action === 'resume-failed' ? 'changes' : action,
      comment,
      at: this.clock.now().toISOString(),
    });
    return { record: updated, note };
  }

  // Цикл стоит — коммиты отменяются сразу, от новых к старым; идёт — отмена ставится задачей агенту
  private async revert(
    project: Project,
    record: IterationRecord,
    commits: IterationRecord['commits'],
    comment: string | null,
  ): Promise<string> {
    if (commits.length === 0)
      throw new DomainError('review-no-commits', t('errors:reviewNoCommits'));
    const reason = comment ? `: ${comment}` : '';
    if (this.loops().isActive(project.id)) {
      await this.prependTask(
        project,
        t('agent:review.revertAll', {
          number: record.number,
          commits: commits.map(c => `${c.repo} ${c.sha.slice(0, 8)}`).join(', '),
          reason,
        }),
      );
      return t('journal:review.revertQueued');
    }
    for (const commit of [...commits].reverse()) {
      const dir = this.repoDir(project, commit.repo);
      if ((await this.git.dirtyFiles(dir)).length > 0)
        throw new DomainError('repo-dirty', t('errors:repoDirtyRevert', { repo: commit.repo }));
      if (!(await this.git.revert(dir, commit.sha))) {
        await this.prependTask(
          project,
          t('agent:review.revertConflict', {
            repo: commit.repo,
            sha: commit.sha.slice(0, 8),
            number: record.number,
            reason,
          }),
        );
        return t('journal:review.revertConflict', { sha: commit.sha.slice(0, 8) });
      }
    }
    return t('journal:review.reverted', { count: commits.length });
  }

  // Новая задача встаёт перед первой: цикл возьмёт её следующей
  private async prependTask(project: Project, title: string): Promise<void> {
    await this.backlog.add(
      project.id,
      [{ title, body: '', tags: [] }],
      'top',
      'human',
      null,
      this.clock.now().toISOString(),
    );
  }

  private async load(iterationId: string): Promise<{ project: Project; record: IterationRecord }> {
    const record = await this.iterations.findById(iterationId);
    if (!record) throw new DomainError('iteration-not-found', t('errors:iterationNotFound'));
    return { project: await this.projects.get(record.projectId), record };
  }

  private repoDir(project: Project, repoName: string): string {
    const repo = project.config.repos.find(item => item.name === repoName);
    if (!repo) throw new DomainError('repo-unknown', t('errors:repoUnknown', { name: repoName }));
    return project.repoDir(repo);
  }
}
