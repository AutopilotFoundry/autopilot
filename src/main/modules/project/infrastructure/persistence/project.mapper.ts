import type { ConfigReadResult } from '../../application/ports/config-store.port';
import { Project } from '../../domain/project.entity';

import type { ProjectOrmEntity } from './project-orm.entity';

// Запись реестра и config.json из папки вместе дают доменный проект
export class ProjectMapper {
  public static toDomain(row: ProjectOrmEntity, loaded: ConfigReadResult): Project {
    return new Project(row.id, row.rootDir, row.createdAt, loaded.config, loaded.error);
  }
}
