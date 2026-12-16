import { isAbsolute, join, relative, resolve } from 'node:path';

import { LOOP_DIR_NAME } from '@shared/loop';
import type { ProjectConfig, RepoConfig } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';

export { LOOP_DIR_NAME };
// Прежнее имя папки цикла: такие проекты переезжают в LOOP_DIR_NAME при первом обращении
export const LEGACY_LOOP_DIR_NAME = '.ai-loop';

// Проект: папка на диске и её конфигурация. Битая конфигурация не мешает открыть проект, но не даёт запустить цикл
export class Project {
  public constructor(
    public readonly id: string,
    public readonly rootDir: string,
    public readonly createdAt: string,
    private readonly loadedConfig: ProjectConfig | null,
    public readonly configError: string | null,
  ) {}

  public get loopDir(): string {
    return join(this.rootDir, LOOP_DIR_NAME);
  }

  public get logsDir(): string {
    return join(this.loopDir, 'logs');
  }

  public get name(): string {
    return this.loadedConfig?.name ?? this.rootDir.split('/').at(-1) ?? this.rootDir;
  }

  public get maybeConfig(): ProjectConfig | null {
    return this.loadedConfig;
  }

  public get config(): ProjectConfig {
    if (!this.loadedConfig) {
      throw new DomainError(
        'config-invalid',
        t('errors:projectConfigUnreadable', {
          error: this.configError ?? t('errors:projectConfigNoFile'),
        }),
      );
    }
    return this.loadedConfig;
  }

  public get workDir(): string {
    return this.inside(this.config.workDir);
  }

  public repoDir(repo: RepoConfig): string {
    return this.inside(repo.path);
  }

  // Путь внутри проекта: открывать в Finder и писать можно только сюда
  public contains(path: string): boolean {
    const rel = relative(this.rootDir, resolve(path));
    return !rel.startsWith('..') && !isAbsolute(rel);
  }

  private inside(path: string): string {
    const full = resolve(this.rootDir, path);
    if (!this.contains(full))
      throw new DomainError('path-outside', t('errors:pathOutside', { path }));
    return full;
  }
}
