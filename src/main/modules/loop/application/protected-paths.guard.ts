import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { protectedGlob } from '@shared/project-config';

import type { GitClient } from '../../../platform/git/git.client';
import type { Project } from '../../project';

// Неотслеживаемые защищённые файлы (.env и подобные) git не вернёт: их содержимое запоминается, но не больше этого
const UNTRACKED_SNAPSHOT_LIMIT_BYTES = 20 * 1024 * 1024;
const RESTORE_COMMIT_MESSAGE = 'chore(autopilot): restore protected files';

interface RepoState {
  name: string;
  dir: string;
  // HEAD на старте сессии и снимок рабочего дерева (с правками человека) на тот же момент
  head: string;
  base: string;
  untracked: Map<string, Buffer>;
}

export interface ProtectedRestoreReport {
  restored: string[];
  // Неотслеживаемые файлы больше лимита снимка: их изменение вернуть нельзя
  unguarded: string[];
}

// Защищённые пути проекта: правка любым агентом и любым способом (инструмент, Bash, коммит) отменяется после сессии.
// Закоммиченная правка отменяется отдельным коммитом, правки человека в рабочем дереве сохраняются
export class ProtectedPathsGuard {
  public constructor(private readonly git: GitClient) {}

  public async capture(project: Project): Promise<ProtectedPathsCapture | null> {
    const globs = project.config.protectedPaths.map(item => protectedGlob(item.pattern));
    if (globs.length === 0) return null;
    let budget = UNTRACKED_SNAPSHOT_LIMIT_BYTES;
    const unguarded: string[] = [];
    const repos: RepoState[] = [];
    for (const repo of project.config.repos) {
      const dir = project.repoDir(repo);
      const head = await this.git.head(dir);
      const base = (await this.git.stashCreate(dir)) ?? head;
      const untracked = new Map<string, Buffer>();
      for (const file of await this.git.untrackedFiles(dir, globs, true)) {
        const data = await readFile(join(dir, file)).catch(() => null);
        if (!data) continue;
        if (data.length > budget) {
          unguarded.push(`${repo.name}/${file}`);
          continue;
        }
        budget -= data.length;
        untracked.set(file, data);
      }
      repos.push({ name: repo.name, dir, head, base, untracked });
    }
    return new ProtectedPathsCapture(this.git, globs, repos, unguarded);
  }
}

export class ProtectedPathsCapture {
  public constructor(
    private readonly git: GitClient,
    private readonly globs: string[],
    private readonly repos: RepoState[],
    private readonly unguarded: string[],
  ) {}

  public async restore(): Promise<ProtectedRestoreReport> {
    const restored: string[] = [];
    for (const repo of this.repos) {
      for (const file of await this.restoreRepo(repo)) restored.push(`${repo.name}/${file}`);
    }
    return { restored, unguarded: this.unguarded };
  }

  private async restoreRepo(repo: RepoState): Promise<string[]> {
    const touched = new Set<string>();
    // Закоммиченные правки: файл возвращается к состоянию до сессии и фиксируется отдельным коммитом
    const committed = await this.git.diffNames(repo.dir, repo.head, 'HEAD', this.globs);
    if (committed.length > 0) {
      const existed = await this.split(repo.dir, repo.head, committed);
      await this.git.checkoutPaths(repo.dir, repo.head, existed.yes);
      await this.git.removePaths(repo.dir, existed.no);
      await this.git.commitPaths(repo.dir, RESTORE_COMMIT_MESSAGE, committed);
      for (const file of committed) touched.add(file);
    }
    // Рабочее дерево: к снимку на старте сессии, вместе с незакоммиченными правками человека
    const changed = await this.git.diffNames(repo.dir, repo.base, null, this.globs);
    const created = (await this.git.untrackedFiles(repo.dir, this.globs, true)).filter(
      file => !repo.untracked.has(file),
    );
    const existed = await this.split(repo.dir, repo.base, changed);
    await this.git.checkoutPaths(repo.dir, repo.base, existed.yes);
    await this.git.unstagePaths(repo.dir, [...existed.yes, ...existed.no]);
    for (const file of [...existed.no, ...created]) await rm(join(repo.dir, file), { force: true });
    for (const file of [...changed, ...created]) touched.add(file);
    for (const [file, data] of repo.untracked) {
      const now = await readFile(join(repo.dir, file)).catch(() => null);
      if (now && now.equals(data)) continue;
      await writeFile(join(repo.dir, file), data);
      touched.add(file);
    }
    return [...touched];
  }

  private async split(
    dir: string,
    ref: string,
    files: string[],
  ): Promise<{ yes: string[]; no: string[] }> {
    const yes: string[] = [];
    const no: string[] = [];
    for (const file of files) ((await this.git.existsAt(dir, ref, file)) ? yes : no).push(file);
    return { yes, no };
  }
}
