import type { Check, RepoConfig } from '@shared/project-config';

import type { GitClient } from '../../../platform/git/git.client';
import type { ProcessRunner, RunResult } from '../../../platform/process/process-runner';
import { t } from '../../../shared/i18n';
import type { Project } from '../../project';

import type { VideoCheckService } from './video-check.service';

const CHECK_TIMEOUT_MS = 30 * 60_000;
const REASON_TAIL_LINES = 40;

// Репозиторий на старте итерации: с этим HEAD сравниваются коммиты и к нему откатывается работа
export interface RepoHead {
  repo: RepoConfig;
  dir: string;
  head: string;
}

// Планки проверок на время запуска: храповик помнит число ошибок, прогрессивная — что стала зелёной целиком
export class CheckBaselines {
  private readonly counts = new Map<string, number>();
  private readonly fullyClean = new Set<string>();

  public static key(repo: RepoConfig, check: Check): string {
    return `${repo.name}\u0000${check.name}`;
  }

  public count(key: string): number | undefined {
    return this.counts.get(key);
  }

  public setCount(key: string, value: number): void {
    this.counts.set(key, value);
  }

  public isFullyClean(key: string): boolean {
    return this.fullyClean.has(key);
  }

  public markFullyClean(key: string): void {
    this.fullyClean.add(key);
  }

  // Планки как у другого набора: слот берёт планки основной ветки перед новой задачей
  public replaceWith(other: CheckBaselines): void {
    this.counts.clear();
    this.fullyClean.clear();
    for (const [key, value] of other.counts) this.counts.set(key, value);
    for (const key of other.fullyClean) this.fullyClean.add(key);
  }

  // Копия планок для слота параллельной работы: его итерации меряются от планок основной ветки на старте задачи
  public clone(): CheckBaselines {
    const copy = new CheckBaselines();
    for (const [key, value] of this.counts) copy.setCount(key, value);
    for (const key of this.fullyClean) copy.markFullyClean(key);
    return copy;
  }
}

export interface VerificationResult {
  committedRepos: RepoHead[];
  // Причина провала для человека и для сессии починки; null — всё зелёное
  reason: string | null;
}

// Проверка итерации: незакоммиченные правки — провал; затем проверки репозиториев с новыми коммитами, библиотеки первыми
export class VerificationService {
  public constructor(
    private readonly git: GitClient,
    private readonly processes: ProcessRunner,
    private readonly video: VideoCheckService,
  ) {}

  // Замер планок: после удачной итерации повторяется для репозиториев с коммитами, и планка опускается
  public async measureBaselines(
    project: Project,
    repos: RepoConfig[],
    baselines: CheckBaselines,
    signal: AbortSignal,
  ): Promise<string[]> {
    const notes: string[] = [];
    for (const repo of repos) {
      const dir = project.repoDir(repo);
      for (const check of repo.checks) {
        const key = CheckBaselines.key(repo, check);
        if (check.kind === 'ratchet') {
          const result = await this.run(project, check.command, dir, signal);
          const count = countMatches(result.output, check.countPattern);
          baselines.setCount(key, count);
          notes.push(t('journal:verify.baseline', { repo: repo.name, check: check.name, count }));
        } else if (check.kind === 'progressive' && !baselines.isFullyClean(key)) {
          const result = await this.run(project, check.fullCommand, dir, signal);
          if (result.code === 0) baselines.markFullyClean(key);
          notes.push(
            t(
              result.code === 0
                ? 'journal:verify.progressiveFull'
                : 'journal:verify.progressiveChanged',
              { repo: repo.name, check: check.name },
            ),
          );
        }
      }
    }
    return notes;
  }

  public async verify(
    project: Project,
    heads: RepoHead[],
    baselines: CheckBaselines,
    signal: AbortSignal,
  ): Promise<VerificationResult> {
    const committedRepos: RepoHead[] = [];
    for (const entry of heads) {
      const dirty = await this.git.dirtyFiles(entry.dir);
      if (dirty.length > 0) {
        return {
          committedRepos,
          reason: t('journal:verify.uncommitted', {
            repo: entry.repo.name,
            files: dirty.slice(0, 20).join('\n'),
          }),
        };
      }
      if ((await this.git.head(entry.dir)) !== entry.head) committedRepos.push(entry);
    }
    const ordered = [
      ...committedRepos.filter(entry => entry.repo.kind === 'lib'),
      ...committedRepos.filter(entry => entry.repo.kind === 'app'),
    ];
    for (const entry of ordered) {
      for (const check of entry.repo.checks) {
        const reason = await this.runCheck(project, entry, check, baselines, signal);
        if (reason) return { committedRepos, reason };
      }
    }
    return { committedRepos, reason: null };
  }

  private async runCheck(
    project: Project,
    entry: RepoHead,
    check: Check,
    baselines: CheckBaselines,
    signal: AbortSignal,
  ): Promise<string | null> {
    const label = `${entry.repo.name}: ${check.name}`;
    const key = CheckBaselines.key(entry.repo, check);
    switch (check.kind) {
      case 'command': {
        const result = await this.run(project, check.command, entry.dir, signal);
        return result.code === 0 ? null : failure(label, result);
      }
      case 'ratchet': {
        const result = await this.run(project, check.command, entry.dir, signal);
        const count = countMatches(result.output, check.countPattern);
        const limit = baselines.count(key) ?? count;
        return count > limit
          ? `${t('journal:verify.ratchet', { label, count, limit })}\n${tail(result.output)}`
          : null;
      }
      case 'progressive': {
        if (baselines.isFullyClean(key)) {
          const result = await this.run(project, check.fullCommand, entry.dir, signal);
          return result.code === 0 ? null : failure(label, result);
        }
        // Пока в репозитории старый долг, проверяются только файлы, изменённые итерацией
        const files = await this.git.changedFiles(entry.dir, entry.head, check.globs);
        if (files.length === 0) return null;
        const result = await this.run(
          project,
          `${check.changedCommand} ${files.map(shellQuote).join(' ')}`,
          entry.dir,
          signal,
        );
        return result.code === 0 ? null : failure(label, result);
      }
      case 'video': {
        // У проекта кода нет настроек видео: проверка видео в нём ничего не проверяет
        const content = project.config.content;
        if (!content) return null;
        return this.video.verify({
          project,
          check,
          content,
          dir: entry.dir,
          base: entry.head,
          label,
          signal,
          run: command => this.run(project, command, entry.dir, signal),
        });
      }
    }
  }

  // Команда проверки получает окружение проекта (порты слота) и подстановки {port:имя}
  private run(
    project: Project,
    command: string,
    cwd: string,
    signal: AbortSignal,
  ): Promise<RunResult> {
    return this.processes.shell(project.expand(command), {
      cwd,
      env: project.env,
      timeoutMs: CHECK_TIMEOUT_MS,
      signal,
    });
  }
}

function failure(label: string, result: RunResult): string {
  return `${label}${result.timedOut ? t('journal:verify.timeout') : ''}\n${tail(result.output)}`;
}

function tail(text: string): string {
  return text.trimEnd().split('\n').slice(-REASON_TAIL_LINES).join('\n');
}

function countMatches(output: string, pattern: string): number {
  return output.match(new RegExp(pattern, 'g'))?.length ?? 0;
}

// Имена файлов из git передаются оболочке в одинарных кавычках
function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
