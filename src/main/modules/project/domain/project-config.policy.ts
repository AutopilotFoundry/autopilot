import type { ProjectConfig } from '@shared/project-config';
import { projectConfigSchema } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';

// Конфигурация проекта: схема плюс правила целостности, которые схемой не выразить
export class ProjectConfigPolicy {
  public parse(input: unknown): ProjectConfig {
    const parsed = projectConfigSchema.safeParse(input);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new DomainError(
        'config-invalid',
        `${issue?.path.join('.') || 'конфигурация'}: ${issue?.message ?? 'ошибка'}`,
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
        throw new DomainError('repo-duplicate', `Репозиторий ${repo.name} указан дважды`);
      if (paths.has(repo.path))
        throw new DomainError('repo-duplicate', `Папка ${repo.path} указана дважды`);
      names.add(repo.name);
      paths.add(repo.path);
      for (const check of repo.checks) {
        if (check.kind === 'ratchet')
          this.assertPattern(check.countPattern, `${repo.name}: ${check.name}`);
      }
    }
    if (!config.repos.some(repo => repo.path === config.workDir) && config.workDir !== '.') {
      throw new DomainError(
        'workdir-unknown',
        `Рабочая папка ${config.workDir} не входит в список репозиториев`,
      );
    }
    const tags = new Set<string>();
    for (const rule of config.tagRules) {
      if (tags.has(rule.tag))
        throw new DomainError('tag-duplicate', `Метка [${rule.tag}] описана дважды`);
      tags.add(rule.tag);
    }
    const subagents = new Set<string>();
    for (const subagent of config.subagents) {
      if (subagents.has(subagent.name))
        throw new DomainError('subagent-duplicate', `Субагент ${subagent.name} описан дважды`);
      subagents.add(subagent.name);
    }
  }

  private assertPattern(pattern: string, where: string): void {
    try {
      new RegExp(pattern);
    } catch {
      throw new DomainError(
        'pattern-invalid',
        `${where}: «${pattern}» не является регулярным выражением`,
      );
    }
  }
}
