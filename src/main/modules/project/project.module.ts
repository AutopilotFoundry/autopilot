import type { DataSource } from 'typeorm';

import type { Trash } from '../../platform/desktop/desktop';
import type { GitClient } from '../../platform/git/git.client';
import type { EventBus } from '../../shared/event-bus';

import { ProjectService } from './application/project.service';
import type { LoopActivity } from './application/project.service';
import { ProjectConfigPolicy } from './domain/project-config.policy';
import { ConfigStore } from './infrastructure/files/config-store';
import { ContentScaffold } from './infrastructure/files/content-scaffold';
import { FolderInspector } from './infrastructure/files/folder-inspector';
import { LoopDirMigrator } from './infrastructure/files/loop-dir-migrator';
import { LoopFiles } from './infrastructure/files/loop-files';
import type { AgentLogParser } from './infrastructure/files/loop-files';
import { ProjectRepository } from './infrastructure/persistence/project.repository';

export interface ProjectModuleDeps {
  dataSource: DataSource;
  git: GitClient;
  bus: EventBus;
  loops: LoopActivity;
  parseAgentLog: AgentLogParser;
  trash: Trash;
}

// Сборка модуля проектов: наружу выходят сервис и порты, которыми пользуются цикл и перенос
export function createProjectModule(deps: ProjectModuleDeps) {
  const configs = new ConfigStore(new LoopDirMigrator(deps.git));
  const files = new LoopFiles(deps.parseAgentLog);
  const inspector = new FolderInspector(deps.git, configs);
  const repository = new ProjectRepository(deps.dataSource, configs);
  const service = new ProjectService(
    repository,
    configs,
    files,
    inspector,
    new ProjectConfigPolicy(),
    deps.git,
    deps.bus,
    deps.loops,
    deps.trash,
    new ContentScaffold(deps.git),
  );
  return { service, files, configs, inspector };
}

export type ProjectModule = ReturnType<typeof createProjectModule>;
