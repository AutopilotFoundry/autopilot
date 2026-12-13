import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { z } from 'zod';

import type { DetectedRepo, FolderInspection } from '@shared/api';
import type { Check } from '@shared/project-config';

import type { GitClient } from '../../../../platform/git/git.client';
import type { ConfigStorePort } from '../../application/ports/config-store.port';
import type { FolderInspectorPort } from '../../application/ports/folder-inspector.port';

const packageSchema = z.object({
  scripts: z.record(z.string()).optional(),
  main: z.string().optional(),
  types: z.string().optional(),
  exports: z.unknown().optional(),
});

const ESLINT_CONFIGS = [
  'eslint.config.js',
  'eslint.config.mjs',
  'eslint.config.cjs',
  'eslint.config.ts',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.json',
];

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

export interface RepoFacts extends Omit<DetectedRepo, 'suggestedChecks' | 'suggestedRebuild'> {
  hasAppTsconfig: boolean;
  hasSrc: boolean;
}

// Разбор папки будущего проекта: git репозитории в ней и на уровень ниже, их скрипты и подходящие проверки
export class FolderInspector implements FolderInspectorPort {
  public constructor(
    private readonly git: GitClient,
    private readonly configs: ConfigStorePort,
  ) {}

  public async inspect(path: string): Promise<FolderInspection> {
    const inspection = await this.scan(path);
    return { ...inspection, repos: inspection.repos.map(repo => this.withSuggestions(repo)) };
  }

  public async inspectRepo(rootDir: string, dir: string): Promise<DetectedRepo> {
    return this.withSuggestions(await this.facts(rootDir, dir));
  }

  private withSuggestions(repo: RepoFacts): DetectedRepo {
    const suggestion = suggestChecks(repo);
    return {
      ...repo,
      suggestedChecks: suggestion.checks,
      suggestedRebuild: suggestion.rebuildCommand ?? null,
    };
  }

  private async scan(
    path: string,
  ): Promise<Omit<FolderInspection, 'repos'> & { repos: RepoFacts[] }> {
    if (!(await exists(path))) {
      return { path, exists: false, isGitRepo: false, hasLoopConfig: false, repos: [] };
    }
    const isGitRepo = await this.git.isRepo(path);
    const repos: RepoFacts[] = [];
    if (isGitRepo) repos.push(await this.facts(path, path));
    else {
      const entries = await readdir(path, { withFileTypes: true });
      const dirs = entries.filter(
        entry =>
          entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules',
      );
      const found = await Promise.all(
        dirs.map(async entry => {
          const dir = join(path, entry.name);
          return (await exists(join(dir, '.git'))) ? this.facts(path, dir) : null;
        }),
      );
      for (const repo of found) if (repo) repos.push(repo);
    }
    return { path, exists: true, isGitRepo, hasLoopConfig: await this.configs.exists(path), repos };
  }

  private async facts(rootDir: string, dir: string): Promise<RepoFacts> {
    const pkgPath = join(dir, 'package.json');
    const hasPackageJson = await exists(pkgPath);
    // Битый package.json не мешает подключить репозиторий: проверки просто не подберутся
    const pkg = hasPackageJson
      ? packageSchema.safeParse(await readFile(pkgPath, 'utf8').then(parseJson))
      : null;
    const scripts = pkg?.success ? (pkg.data.scripts ?? {}) : {};
    const [hasTsconfig, hasAppTsconfig, hasSrc, eslintFound] = await Promise.all([
      exists(join(dir, 'tsconfig.json')),
      exists(join(dir, 'tsconfig.app.json')),
      exists(join(dir, 'src')),
      Promise.all(ESLINT_CONFIGS.map(name => exists(join(dir, name)))),
    ]);
    const isLibrary =
      pkg?.success === true &&
      (pkg.data.types !== undefined || pkg.data.exports !== undefined) &&
      scripts.dev === undefined &&
      scripts.start === undefined;
    return {
      name: basename(dir),
      path: relative(rootDir, dir) || '.',
      hasPackageJson,
      scripts: Object.keys(scripts),
      hasTsconfig,
      hasEslint: eslintFound.some(Boolean),
      suggestedKind: isLibrary ? 'lib' : 'app',
      hasAppTsconfig,
      hasSrc,
    };
  }
}

// Проверки по умолчанию для найденного репозитория: тип, сборка библиотеки и линт без предупреждений
export function suggestChecks(repo: RepoFacts): { checks: Check[]; rebuildCommand?: string } {
  const checks: Check[] = [];
  const lintTarget = repo.hasSrc ? 'src' : '.';
  if (repo.scripts.includes('typecheck'))
    checks.push({ kind: 'command', name: 'typecheck', command: 'npm run -s typecheck' });
  else if (repo.hasAppTsconfig) {
    checks.push({
      kind: 'ratchet',
      name: 'tsc',
      command: 'npx tsc --noEmit -p tsconfig.app.json',
      countPattern: 'error TS',
    });
  } else if (repo.hasTsconfig)
    checks.push({ kind: 'command', name: 'tsc', command: 'npx tsc --noEmit -p tsconfig.json' });
  const hasBuild = repo.scripts.includes('build');
  if (repo.suggestedKind === 'lib' && hasBuild)
    checks.push({ kind: 'command', name: 'build', command: 'npm run -s build' });
  if (repo.hasEslint) {
    checks.push(
      repo.hasAppTsconfig
        ? {
            kind: 'progressive',
            name: 'eslint',
            fullCommand: 'npx eslint . --max-warnings 0',
            changedCommand: 'npx eslint --max-warnings 0',
            globs: ['*.ts', '*.tsx'],
          }
        : { kind: 'command', name: 'eslint', command: `npx eslint ${lintTarget} --max-warnings 0` },
    );
  }
  return repo.suggestedKind === 'lib' && hasBuild
    ? { checks, rebuildCommand: 'npm run -s build' }
    : { checks };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
