import { appendFile, mkdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { DomainError } from '../../shared/domain-error';
import { t } from '../../shared/i18n';
import type { ProcessRunner } from '../process/process-runner';

export interface GitCommit {
  sha: string;
  subject: string;
}

const FIELD_SEPARATOR = '\x1f';
const GIT_TIMEOUT_MS = 120_000;

// Git через CLI без оболочки: аргументы идут списком, имена веток и файлов не интерпретируются
export class GitClient {
  public constructor(private readonly runner: ProcessRunner) {}

  public async isRepo(dir: string): Promise<boolean> {
    const result = await this.runner.run('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], {
      cwd: dir,
      timeoutMs: 10_000,
    });
    return result.code === 0 && result.output.trim() === 'true';
  }

  // check-ignore отвечает кодом: 0 — путь игнорируется, 1 — нет; иное — ошибка git
  public async isIgnored(dir: string, path: string): Promise<boolean> {
    const result = await this.runner.run('git', ['-C', dir, 'check-ignore', '-q', '--', path], {
      cwd: dir,
      timeoutMs: 10_000,
    });
    if (result.code === 0) return true;
    if (result.code === 1) return false;
    throw new DomainError(
      'git-failed',
      t('errors:gitFailed', {
        command: 'check-ignore',
        dir,
        output: result.output.trim().slice(-500),
      }),
    );
  }

  public async head(dir: string): Promise<string> {
    return (await this.git(dir, ['rev-parse', 'HEAD'])).trim();
  }

  public async currentBranch(dir: string): Promise<string | null> {
    const name = (await this.git(dir, ['branch', '--show-current'])).trim();
    return name || null;
  }

  public async branchExists(dir: string, branch: string): Promise<boolean> {
    const result = await this.runner.run(
      'git',
      ['-C', dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`],
      {
        cwd: dir,
        timeoutMs: 10_000,
      },
    );
    return result.code === 0;
  }

  public async dirtyFiles(dir: string): Promise<string[]> {
    const output = await this.git(dir, ['status', '--porcelain']);
    return output.split('\n').filter(line => line.trim().length > 0);
  }

  public async createBranch(dir: string, branch: string): Promise<void> {
    await this.git(dir, ['switch', '-q', '-c', branch]);
  }

  public async switchBranch(dir: string, branch: string): Promise<void> {
    await this.git(dir, ['switch', '-q', branch]);
  }

  public async isAncestor(dir: string, ancestor: string, ref: string): Promise<boolean> {
    const result = await this.runner.run(
      'git',
      ['-C', dir, 'merge-base', '--is-ancestor', ancestor, ref],
      { cwd: dir, timeoutMs: 10_000 },
    );
    return result.code === 0;
  }

  // Основная ветка репозитория: та, на которую указывает origin/HEAD, иначе main или master; null — не нашлась
  public async mainBranch(dir: string): Promise<string | null> {
    const remote = await this.runner.run(
      'git',
      ['-C', dir, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'],
      { cwd: dir, timeoutMs: 10_000 },
    );
    const fromRemote = remote.code === 0 ? remote.output.trim().replace(/^origin\//, '') : '';
    if (fromRemote && (await this.branchExists(dir, fromRemote))) return fromRemote;
    for (const name of ['main', 'master']) if (await this.branchExists(dir, name)) return name;
    return null;
  }

  public async mergeBase(dir: string, a: string, b: string): Promise<string | null> {
    const result = await this.runner.run('git', ['-C', dir, 'merge-base', a, b], {
      cwd: dir,
      timeoutMs: 10_000,
    });
    return result.code === 0 ? result.output.trim() || null : null;
  }

  public async commitsSince(dir: string, base: string): Promise<GitCommit[]> {
    const output = await this.git(dir, [
      'log',
      '--reverse',
      `--format=%H${FIELD_SEPARATOR}%s`,
      `${base}..HEAD`,
    ]);
    return output
      .split('\n')
      .filter(line => line.includes(FIELD_SEPARATOR))
      .map(line => {
        const [sha = '', subject = ''] = line.split(FIELD_SEPARATOR);
        return { sha, subject };
      });
  }

  public async changedFiles(dir: string, base: string, globs: string[]): Promise<string[]> {
    const output = await this.git(dir, [
      'diff',
      '--name-only',
      '--diff-filter=d',
      base,
      'HEAD',
      '--',
      ...globs,
    ]);
    return output.split('\n').filter(line => line.length > 0);
  }

  // Файлы, изменённые от base до HEAD, со счётчиками строк; двоичные файлы git отмечает прочерком
  public async diffStats(
    dir: string,
    base: string,
  ): Promise<{ path: string; added: number; removed: number }[]> {
    const output = await this.git(dir, ['diff', '--numstat', base, 'HEAD']);
    return output
      .split('\n')
      .filter(line => line.includes('\t'))
      .map(line => {
        const [added = '0', removed = '0', ...path] = line.split('\t');
        return { path: path.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 };
      });
  }

  // Файлы коммита со счётчиками строк; двоичные файлы git отмечает прочерком
  public async commitStats(
    dir: string,
    sha: string,
  ): Promise<{ path: string; added: number; removed: number }[]> {
    const output = await this.git(dir, ['show', '--numstat', '--format=', sha]);
    return output
      .split('\n')
      .filter(line => line.includes('\t'))
      .map(line => {
        const [added = '0', removed = '0', ...path] = line.split('\t');
        return { path: path.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 };
      });
  }

  // Полный текст коммита для просмотра; длинный обрезается — целиком его покажет git
  public async patch(
    dir: string,
    sha: string,
    limit: number,
  ): Promise<{ patch: string; truncated: boolean }> {
    const output = await this.git(dir, [
      'show',
      '--stat',
      '--patch',
      '--format=%H%n%an, %ad%n%n%s%n%n%b',
      '--date=local',
      sha,
    ]);
    return output.length > limit
      ? { patch: output.slice(0, limit), truncated: true }
      : { patch: output, truncated: false };
  }

  // Отмена коммита новым коммитом; при конфликте git возвращается к исходному состоянию
  public async revert(dir: string, sha: string): Promise<boolean> {
    const result = await this.runner.run('git', ['-C', dir, 'revert', '--no-edit', sha], {
      cwd: dir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    if (result.code === 0) return true;
    await this.runner.run('git', ['-C', dir, 'revert', '--abort'], {
      cwd: dir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    return false;
  }

  public async hasRemote(dir: string, remote: string): Promise<boolean> {
    const output = await this.git(dir, ['remote']);
    return output.split('\n').some(line => line.trim() === remote);
  }

  public async push(dir: string, remote: string, branch: string): Promise<void> {
    await this.git(dir, ['push', '-u', remote, branch]);
  }

  public async pointBranchAtHead(dir: string, branch: string): Promise<void> {
    await this.git(dir, ['branch', '-q', '-f', branch, 'HEAD']);
  }

  public async stash(dir: string, message: string): Promise<void> {
    await this.git(dir, ['stash', 'push', '-q', '-u', '-m', message]);
  }

  public async resetHard(dir: string, ref: string): Promise<void> {
    await this.git(dir, ['reset', '-q', '--hard', ref]);
    await this.git(dir, ['clean', '-qfd']);
  }

  // Строка в .git/info/exclude: скрывает папку от git status, не трогая .gitignore проекта.
  // Шаблон считается от корня репозитория, в котором лежит папка
  public async excludeLocally(folder: string): Promise<void> {
    const topLevel = (await this.git(folder, ['rev-parse', '--show-toplevel'])).trim();
    const pattern = `/${relative(topLevel, folder)}/`;
    const gitDir = (await this.git(folder, ['rev-parse', '--absolute-git-dir'])).trim();
    const infoDir = join(gitDir, 'info');
    const excludeFile = join(infoDir, 'exclude');
    await mkdir(infoDir, { recursive: true });
    const current = await readFile(excludeFile, 'utf8').catch(() => '');
    if (current.split('\n').some(line => line.trim() === pattern)) return;
    const separator = current === '' || current.endsWith('\n') ? '' : '\n';
    await appendFile(excludeFile, `${separator}${pattern}\n`);
  }

  public async version(cwd: string): Promise<string | null> {
    const result = await this.runner.run('git', ['--version'], { cwd, timeoutMs: 10_000 });
    return result.code === 0 ? result.output.trim() : null;
  }

  // Снимок рабочего дерева коммитом без изменения дерева и индекса; null — правок нет
  public async stashCreate(dir: string): Promise<string | null> {
    const output = (await this.git(dir, ['stash', 'create'])).trim();
    return output || null;
  }

  // Изменённые файлы по шаблонам: между коммитами или (to = null) между коммитом и рабочим деревом
  public async diffNames(
    dir: string,
    from: string,
    to: string | null,
    globs: string[],
  ): Promise<string[]> {
    const output = await this.git(dir, [
      'diff',
      '--name-only',
      '--no-renames',
      from,
      ...(to ? [to] : []),
      '--',
      ...globs.map(glob => `:(glob)${glob}`),
    ]);
    return output.split('\n').filter(line => line.length > 0);
  }

  // Неотслеживаемые файлы по шаблонам; withIgnored — и скрытые .gitignore (.env и подобные)
  public async untrackedFiles(
    dir: string,
    globs: string[],
    withIgnored: boolean,
  ): Promise<string[]> {
    const output = await this.git(dir, [
      'ls-files',
      '--others',
      ...(withIgnored ? [] : ['--exclude-standard']),
      '--',
      ...globs.map(glob => `:(glob)${glob}`),
    ]);
    return output.split('\n').filter(line => line.length > 0);
  }

  public async existsAt(dir: string, ref: string, path: string): Promise<boolean> {
    const result = await this.runner.run('git', ['-C', dir, 'cat-file', '-e', `${ref}:${path}`], {
      cwd: dir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    return result.code === 0;
  }

  public async checkoutPaths(dir: string, ref: string, paths: string[]): Promise<void> {
    if (paths.length > 0) await this.git(dir, ['checkout', ref, '--', ...paths]);
  }

  public async removePaths(dir: string, paths: string[]): Promise<void> {
    if (paths.length > 0) await this.git(dir, ['rm', '-q', '-f', '--', ...paths]);
  }

  public async unstagePaths(dir: string, paths: string[]): Promise<void> {
    if (paths.length > 0) await this.git(dir, ['reset', '-q', '--', ...paths]);
  }

  // Новый репозиторий с пустым первым коммитом: у цикла есть HEAD для веток, а файлы человека не коммитятся за него
  public async initEmpty(dir: string, message: string): Promise<void> {
    await this.git(dir, ['init', '-q']);
    await this.git(dir, ['commit', '-q', '--no-verify', '--allow-empty', '-m', message]);
  }

  // Новый репозиторий с первым коммитом всего содержимого папки
  public async initWithCommit(dir: string, message: string): Promise<void> {
    await this.git(dir, ['init', '-q']);
    await this.git(dir, ['add', '-A']);
    await this.git(dir, ['commit', '-q', '--no-verify', '-m', message]);
  }

  // Коммит только этих путей: остальные правки индекса и дерева не попадают
  public async commitPaths(dir: string, message: string, paths: string[]): Promise<void> {
    if (paths.length > 0)
      await this.git(dir, ['commit', '-q', '--no-verify', '-m', message, '--', ...paths]);
  }

  // Копии репозитория (git worktree) для параллельной работы. Копия создаётся без ветки, на коммите ref
  public async addWorktree(dir: string, path: string, ref: string): Promise<void> {
    await this.git(dir, ['worktree', 'add', '-q', '--detach', path, ref]);
  }

  // Пути копий репозитория, кроме основной папки; прежде удалённые вручную забываются
  public async worktrees(dir: string): Promise<string[]> {
    await this.git(dir, ['worktree', 'prune']);
    const output = await this.git(dir, ['worktree', 'list', '--porcelain']);
    return output
      .split('\n')
      .filter(line => line.startsWith('worktree '))
      .map(line => line.slice('worktree '.length))
      .slice(1);
  }

  public async removeWorktree(dir: string, path: string): Promise<void> {
    await this.git(dir, ['worktree', 'remove', '--force', path]);
  }

  // Коммит ref; null — такого нет
  public async resolve(dir: string, ref: string): Promise<string | null> {
    const result = await this.runner.run(
      'git',
      ['-C', dir, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
      { cwd: dir, timeoutMs: 10_000 },
    );
    return result.code === 0 ? result.output.trim() || null : null;
  }

  public async checkoutDetached(dir: string, ref: string): Promise<void> {
    await this.git(dir, ['switch', '-q', '--detach', ref]);
  }

  // Новая ветка от ref в этой папке; занятое имя — ошибка, существующая ветка не переставляется
  public async checkoutNewBranch(dir: string, branch: string, ref: string): Promise<void> {
    await this.git(dir, ['switch', '-q', '-c', branch, ref]);
  }

  public async countCommits(dir: string, from: string, to: string): Promise<number> {
    return Number((await this.git(dir, ['rev-list', '--count', `${from}..${to}`])).trim()) || 0;
  }

  // Перебазирование текущей ветки на onto. Конфликт оставляет перебазирование незаконченным: его доводит агент
  // или отменяет rebaseAbort. Редактор не открывается: сообщения коммитов остаются прежними
  public async rebase(dir: string, onto: string): Promise<{ ok: boolean; conflicts: string[] }> {
    const result = await this.runner.run('git', ['-C', dir, 'rebase', '-q', onto], {
      cwd: dir,
      timeoutMs: GIT_TIMEOUT_MS,
      env: { GIT_EDITOR: 'true' },
    });
    if (result.code === 0) return { ok: true, conflicts: [] };
    if (!(await this.rebaseInProgress(dir)))
      throw new DomainError(
        'git-failed',
        t('errors:gitFailed', { command: 'rebase', dir, output: result.output.trim().slice(-500) }),
      );
    return { ok: false, conflicts: await this.conflictedFiles(dir) };
  }

  // Дописать трейлер в сообщения коммитов base..HEAD: rebase переигрывает их с теми же деревьями, меняются только
  // сообщения и sha. Хуки проекта не запускаются (код уже проверен), тот же трейлер не дублируется, незакоммиченное
  // откладывается и возвращается. false — не вышло: перебазирование отменено, коммиты как были
  public async addTrailer(dir: string, base: string, trailer: string): Promise<boolean> {
    const amend = `git commit --amend --no-edit --no-verify --allow-empty --trailer '${trailer.replaceAll("'", '')}'`;
    const result = await this.runner.run(
      'git',
      [
        '-C',
        dir,
        '-c',
        'core.hooksPath=/dev/null',
        'rebase',
        '-q',
        '--autostash',
        '--rebase-merges',
        '--exec',
        amend,
        base,
      ],
      { cwd: dir, timeoutMs: GIT_TIMEOUT_MS, env: { GIT_EDITOR: 'true' } },
    );
    if (result.code === 0) return true;
    if (await this.rebaseInProgress(dir)) await this.rebaseAbort(dir);
    return false;
  }

  // Перебазирование не закончено, пока в папке git лежит его состояние (rebase-merge или rebase-apply). REBASE_HEAD
  // для этого не годится: git оставляет его и после конца перебазирования
  public async rebaseInProgress(dir: string): Promise<boolean> {
    for (const name of ['rebase-merge', 'rebase-apply']) {
      const path = (
        await this.git(dir, ['rev-parse', '--path-format=absolute', '--git-path', name])
      ).trim();
      if (
        await stat(path).then(
          () => true,
          () => false,
        )
      )
        return true;
    }
    return false;
  }

  public async rebaseAbort(dir: string): Promise<void> {
    if (await this.rebaseInProgress(dir)) await this.git(dir, ['rebase', '--abort']);
  }

  public async conflictedFiles(dir: string): Promise<string[]> {
    const output = await this.git(dir, ['diff', '--name-only', '--diff-filter=U']);
    return output.split('\n').filter(line => line.length > 0);
  }

  // Перемотка ветки вперёд на sha. Ветка, выбранная в папке, двигается слиянием без нового коммита (рабочее дерево
  // обновляется вместе с ней), остальные — ссылкой с проверкой прежнего значения: чужое движение ветки не затирается
  public async fastForward(dir: string, branch: string, from: string, to: string): Promise<void> {
    if ((await this.currentBranch(dir)) === branch) {
      await this.git(dir, ['merge', '-q', '--ff-only', to]);
      return;
    }
    await this.git(dir, ['update-ref', `refs/heads/${branch}`, to, from]);
  }

  // Возврат ветки на прежний коммит после неудачной перемотки соседнего репозитория; правки рабочего дерева
  // человека сохраняются (--keep отказывается их затирать)
  public async rewind(dir: string, branch: string, from: string, to: string): Promise<void> {
    if ((await this.currentBranch(dir)) === branch) {
      await this.git(dir, ['reset', '-q', '--keep', to]);
      return;
    }
    await this.git(dir, ['update-ref', `refs/heads/${branch}`, to, from]);
  }

  public async pointBranch(dir: string, branch: string, ref: string): Promise<void> {
    await this.git(dir, ['branch', '-q', '-f', branch, ref]);
  }

  private async git(dir: string, args: string[]): Promise<string> {
    const result = await this.runner.run('git', ['-C', dir, ...args], {
      cwd: dir,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    if (result.code !== 0) {
      throw new DomainError(
        'git-failed',
        t('errors:gitFailed', {
          command: args[0] ?? '',
          dir,
          output: result.output.trim().slice(-500),
        }),
      );
    }
    return result.output;
  }
}
