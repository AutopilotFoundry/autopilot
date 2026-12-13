import { joinBacklog, segmentBacklog } from '@shared/backlog';
import type { BacklogSegment } from '@shared/backlog';
import type { IterationRecord } from '@shared/loop';

import type { GitClient } from '../../../platform/git/git.client';
import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import type { IterationRepositoryPort } from '../../iteration';
import type { Project, ProjectService } from '../../project';

import type { LoopSupervisor } from './loop-supervisor';

export type ReviewAction = 'accepted' | 'changes' | 'reverted' | 'resume-failed';

const PATCH_LIMIT = 300_000;
const WRITE_ATTEMPTS = 3;

// Ревью итерации не держит цикл. Решение становится отметкой или задачей агенту в начало бэклога;
// отмена коммитов делается git revert сразу, только когда цикл стоит и рабочие папки свободны
export class ReviewService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly iterations: IterationRepositoryPort,
    private readonly git: GitClient,
    private readonly loops: () => LoopSupervisor,
    private readonly clock: Clock,
  ) {}

  public async patch(
    iterationId: string,
    sha: string,
  ): Promise<{ patch: string; truncated: boolean }> {
    const { project, record } = await this.load(iterationId);
    const commit = record.commits.find(item => item.sha === sha);
    if (!commit) throw new DomainError('commit-unknown', 'Этого коммита нет в итерации');
    return this.git.patch(this.repoDir(project, commit.repo), sha, PATCH_LIMIT);
  }

  public async review(
    iterationId: string,
    action: ReviewAction,
    comment: string | null,
  ): Promise<{ record: IterationRecord; note: string }> {
    const { project, record } = await this.load(iterationId);
    if (record.outcome === 'running')
      throw new DomainError('iteration-running', 'Итерация ещё идёт: ревью — после итога');
    const title = record.task ?? `итерация №${record.number}`;
    const commits = record.commits.filter(commit => commit.sha);
    const commitList = commits.map(commit => `${commit.repo} ${commit.sha.slice(0, 8)}`).join(', ');
    let note: string;
    switch (action) {
      case 'accepted':
        note = 'Итерация принята';
        break;
      case 'changes':
        await this.prependTask(
          project,
          `Доработай итерацию №${record.number} «${title}»: ${comment ?? 'см. ревью'}${commitList ? `. Коммиты: ${commitList}` : ''}`,
        );
        note = 'Задача на доработку поставлена первой в бэклог';
        break;
      case 'resume-failed': {
        if (record.outcome !== 'rolled-back' || !record.failedBranch)
          throw new DomainError(
            'review-not-failed',
            'Довести можно только откатенную итерацию с веткой',
          );
        const reason = (record.reason ?? '').split('\n')[0] ?? '';
        await this.prependTask(
          project,
          `Доведи работу итерации №${record.number} «${title}» из ветки ${record.failedBranch}: перенеси нужное и исправь причину отката (${reason})${comment ? `. ${comment}` : ''}`,
        );
        note = 'Задача довести работу из ветки поставлена первой в бэклог';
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
      throw new DomainError('review-no-commits', 'У итерации нет коммитов для отмены');
    const reason = comment ? `: ${comment}` : '';
    if (this.loops().isActive(project.id)) {
      await this.prependTask(
        project,
        `Отмени коммиты итерации №${record.number} (${commits.map(c => `${c.repo} ${c.sha.slice(0, 8)}`).join(', ')}) через git revert${reason}`,
      );
      return 'Цикл идёт: отмена поставлена агенту первой задачей';
    }
    for (const commit of [...commits].reverse()) {
      const dir = this.repoDir(project, commit.repo);
      if ((await this.git.dirtyFiles(dir)).length > 0)
        throw new DomainError(
          'repo-dirty',
          `В ${commit.repo} есть незакоммиченные правки: отмена не сделана`,
        );
      if (!(await this.git.revert(dir, commit.sha))) {
        await this.prependTask(
          project,
          `Отмени коммит ${commit.repo} ${commit.sha.slice(0, 8)} итерации №${record.number}: git revert дал конфликт${reason}`,
        );
        return `Коммит ${commit.sha.slice(0, 8)} не отменился без конфликта: отмена поставлена агенту задачей`;
      }
    }
    return `Отменено коммитов: ${commits.length}`;
  }

  // Новая задача встаёт перед первой: цикл возьмёт её следующей. Запись с версией файла, при гонке с агентом — повтор
  private async prependTask(project: Project, title: string): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      const current = await this.projects.readFile(project.id, 'backlog');
      const segments = segmentBacklog(current.content);
      const task: BacklogSegment = {
        kind: 'task',
        task: { line: -1, mark: 'open', title, body: '', tags: [] },
      };
      const first = segments.findIndex(segment => segment.kind === 'task');
      const next =
        first === -1
          ? [...segments, task]
          : [...segments.slice(0, first), task, ...segments.slice(first)];
      try {
        await this.projects.writeFile(project.id, 'backlog', joinBacklog(next), current.mtimeMs);
        return;
      } catch (error) {
        if (
          !(error instanceof DomainError && error.code === 'file-changed') ||
          attempt >= WRITE_ATTEMPTS
        )
          throw error;
      }
    }
  }

  private async load(iterationId: string): Promise<{ project: Project; record: IterationRecord }> {
    const record = await this.iterations.findById(iterationId);
    if (!record) throw new DomainError('iteration-not-found', 'Итерация не найдена');
    return { project: await this.projects.get(record.projectId), record };
  }

  private repoDir(project: Project, repoName: string): string {
    const repo = project.config.repos.find(item => item.name === repoName);
    if (!repo)
      throw new DomainError(
        'repo-unknown',
        `Репозитория ${repoName} больше нет в настройках проекта`,
      );
    return project.repoDir(repo);
  }
}
