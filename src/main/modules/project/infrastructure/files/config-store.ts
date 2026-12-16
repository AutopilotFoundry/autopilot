import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { issueWithPath } from '@shared/i18n';
import { projectConfigSchema } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

import { writeFileAtomic } from '../../../../platform/files/atomic-write';
import { t } from '../../../../shared/i18n';
import type { ConfigReadResult, ConfigStorePort } from '../../application/ports/config-store.port';
import { LOOP_DIR_NAME } from '../../domain/project.entity';

import type { LoopDirMigrator } from './loop-dir-migrator';

export const CONFIG_FILE_NAME = 'config.json';

// config.json читается со схемой: битый файл не роняет приложение, а показывается как ошибка проекта
// Перед чтением папка прежнего имени переезжает: config-store — общий вход ко всем проектам
export class ConfigStore implements ConfigStorePort {
  public constructor(private readonly migrator: LoopDirMigrator) {}

  public async read(rootDir: string): Promise<ConfigReadResult> {
    await this.migrator.adopt(rootDir);
    let raw: string;
    try {
      raw = await readFile(this.path(rootDir), 'utf8');
    } catch {
      return {
        config: null,
        error: t('journal:files.noConfig', { path: `${LOOP_DIR_NAME}/${CONFIG_FILE_NAME}` }),
      };
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (error) {
      return {
        config: null,
        error: t('journal:files.notJson', {
          file: CONFIG_FILE_NAME,
          error: error instanceof Error ? error.message : '',
        }),
      };
    }
    const parsed = projectConfigSchema.safeParse(json);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return {
        config: null,
        error: issue ? issueWithPath(issue) : t('journal:files.badSchema'),
      };
    }
    return { config: parsed.data, error: null };
  }

  public async exists(rootDir: string): Promise<boolean> {
    await this.migrator.adopt(rootDir);
    return access(this.path(rootDir)).then(
      () => true,
      () => false,
    );
  }

  public async write(rootDir: string, config: ProjectConfig): Promise<void> {
    await writeFileAtomic(this.path(rootDir), `${JSON.stringify(config, null, 2)}\n`);
  }

  private path(rootDir: string): string {
    return join(rootDir, LOOP_DIR_NAME, CONFIG_FILE_NAME);
  }
}
