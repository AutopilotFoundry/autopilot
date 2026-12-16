import type { IterationDiff } from '@shared/api';

import type { IterationRepositoryPort } from '../../modules/iteration';
import type { ProjectService } from '../../modules/project';
import type { GitClient } from '../../platform/git/git.client';
import { DomainError } from '../../shared/domain-error';
import { t } from '../../shared/i18n';

// Изменения итерации по её коммитам: какие файлы и на сколько строк. Коммиты старого цикла без хешей пропускаются
export class IterationDiffQuery {
  public constructor(
    private readonly iterations: IterationRepositoryPort,
    private readonly projects: ProjectService,
    private readonly git: GitClient,
  ) {}

  public async diff(iterationId: string): Promise<IterationDiff[]> {
    const record = await this.iterations.findById(iterationId);
    if (!record) throw new DomainError('iteration-not-found', t('errors:iterationNotFound'));
    const project = await this.projects.get(record.projectId);
    const repos = new Map(project.config.repos.map(repo => [repo.name, project.repoDir(repo)]));
    const commits = record.commits.filter(commit => commit.sha && repos.has(commit.repo));
    return Promise.all(
      commits.map(async commit => ({
        repo: commit.repo,
        sha: commit.sha,
        subject: commit.subject,
        // Коммит мог исчезнуть (ребейз, сброс ветки): тогда изменения просто не показываются
        files: await this.git
          .commitStats(repos.get(commit.repo) ?? project.rootDir, commit.sha)
          .catch(() => []),
      })),
    );
  }
}
