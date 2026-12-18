import { issueText } from '@shared/i18n';
import type { ProjectConfig } from '@shared/project-config';
import { projectConfigSchema } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';

// Конфигурация проекта: схема плюс правила целостности, которые схемой не выразить
export class ProjectConfigPolicy {
  public parse(input: unknown): ProjectConfig {
    const parsed = projectConfigSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new DomainError(
        'config-invalid',
        t('errors:configIssue', {
          path: issue?.path.join('.') || t('errors:configIssuePath'),
          message: issue ? issueText(issue) : t('errors:configIssueMessage'),
        }),
      );
    }
    this.assertConsistent(parsed.data);
    return parsed.data;
  }

  public assertConsistent(config: ProjectConfig): void {
    const names = new Set<string>();
    const paths = new Set<string>();
    for (const repo of config.repos) {
      if (names.has(repo.name))
        throw new DomainError('repo-duplicate', t('errors:repoDuplicateName', { name: repo.name }));
      if (paths.has(repo.path))
        throw new DomainError('repo-duplicate', t('errors:repoDuplicatePath', { path: repo.path }));
      names.add(repo.name);
      paths.add(repo.path);
      for (const check of repo.checks) {
        if (check.kind === 'ratchet')
          this.assertPattern(check.countPattern, `${repo.name}: ${check.name}`);
      }
    }
    if (!config.repos.some(repo => repo.path === config.workDir) && config.workDir !== '.') {
      throw new DomainError('workdir-unknown', t('errors:workdirUnknown', { dir: config.workDir }));
    }
    const tags = new Set<string>();
    for (const rule of config.tagRules) {
      if (tags.has(rule.tag))
        throw new DomainError('tag-duplicate', t('errors:tagDuplicate', { tag: rule.tag }));
      tags.add(rule.tag);
    }
    const subagents = new Set<string>();
    for (const subagent of config.subagents) {
      if (subagents.has(subagent.name))
        throw new DomainError(
          'subagent-duplicate',
          t('errors:subagentDuplicate', { name: subagent.name }),
        );
      subagents.add(subagent.name);
    }
    this.assertContent(config);
  }

  // Видео-проект без настроек видео не запускается; рубрика публикуется только в объявленные каналы
  private assertContent(config: ProjectConfig): void {
    const { content } = config;
    if (config.kind !== 'content') return;
    if (!content) throw new DomainError('content-missing', t('errors:contentMissing'));
    const files = new Set<string>();
    for (const item of content.library) {
      if (files.has(item.file))
        throw new DomainError(
          'library-duplicate',
          t('errors:libraryDuplicate', { file: item.file }),
        );
      files.add(item.file);
    }
    for (const series of content.series)
      for (const character of series.characters) {
        const missing = character.references.find(file => !files.has(file));
        if (missing)
          throw new DomainError(
            'library-missing',
            t('errors:libraryMissing', { name: character.name, file: missing }),
          );
      }
    const channels = new Set(content.publish.channels.map(channel => channel.name));
    for (const series of content.series) {
      const unknown = series.channels.find(channel => !channels.has(channel));
      if (unknown)
        throw new DomainError(
          'channel-unknown',
          t('errors:channelUnknown', { series: series.name, channel: unknown }),
        );
    }
  }

  private assertPattern(pattern: string, where: string): void {
    try {
      new RegExp(pattern);
    } catch {
      throw new DomainError('pattern-invalid', t('errors:patternInvalid', { where, pattern }));
    }
  }
}
