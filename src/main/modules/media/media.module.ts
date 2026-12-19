import type { DataSource } from 'typeorm';

import type { Clock } from '../../shared/clock';
import type { Project } from '../project';

import { LibraryService } from './application/library.service';
import { MediaService } from './application/media.service';
import type { MediaDeps } from './application/media.service';
import type { MediaSessionPort, SecretSourcePort } from './application/ports/media-session.port';
import { MediaCostPolicy } from './domain/media-cost.policy';
import { MediaPathPolicy } from './domain/media-path.policy';
import { GeneratorRegistry } from './infrastructure/generators/generator-registry';
import { MediaRepository } from './infrastructure/persistence/media.repository';

export interface MediaModuleDeps {
  dataSource: DataSource;
  sessions: MediaSessionPort;
  secrets: SecretSourcePort;
  clock: Clock;
  releases: MediaDeps['releases'];
  projects: { get(projectId: string): Promise<Project> };
}

// Сборка модуля генерации: адаптеры провайдеров, учёт ассетов и бюджета, команда агента autopilot media
export function createMediaModule(deps: MediaModuleDeps) {
  const repository = new MediaRepository(deps.dataSource);
  const service = new MediaService({
    sessions: deps.sessions,
    secrets: deps.secrets,
    generators: new GeneratorRegistry(),
    repository,
    costs: new MediaCostPolicy(),
    paths: new MediaPathPolicy(),
    clock: deps.clock,
    releases: deps.releases,
  });
  return { service, repository, library: new LibraryService(deps.projects) };
}

export type MediaModule = ReturnType<typeof createMediaModule>;
