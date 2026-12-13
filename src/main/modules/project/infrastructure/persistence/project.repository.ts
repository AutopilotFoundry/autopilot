import { randomUUID } from 'node:crypto';
import type { DataSource, Repository } from 'typeorm';

import type { ConfigStorePort } from '../../application/ports/config-store.port';
import type { ProjectRepositoryPort } from '../../application/ports/project-repository.port';
import type { Project } from '../../domain/project.entity';

import { ProjectOrmEntity } from './project-orm.entity';
import { ProjectMapper } from './project.mapper';

export class ProjectRepository implements ProjectRepositoryPort {
  private readonly repository: Repository<ProjectOrmEntity>;

  public constructor(
    dataSource: DataSource,
    private readonly configs: ConfigStorePort,
  ) {
    this.repository = dataSource.getRepository(ProjectOrmEntity);
  }

  public async list(): Promise<Project[]> {
    const rows = await this.repository.find({ order: { createdAt: 'ASC' } });
    return Promise.all(rows.map(row => this.toDomain(row)));
  }

  public async findById(projectId: string): Promise<Project | null> {
    const row = await this.repository.findOneBy({ id: projectId });
    return row ? this.toDomain(row) : null;
  }

  public async findByRoot(rootDir: string): Promise<Project | null> {
    const row = await this.repository.findOneBy({ rootDir });
    return row ? this.toDomain(row) : null;
  }

  public async add(rootDir: string): Promise<Project> {
    const row = this.repository.create({
      id: randomUUID(),
      rootDir,
      createdAt: new Date().toISOString(),
    });
    return this.toDomain(await this.repository.save(row));
  }

  public async remove(projectId: string): Promise<void> {
    await this.repository.delete({ id: projectId });
  }

  private async toDomain(row: ProjectOrmEntity): Promise<Project> {
    return ProjectMapper.toDomain(row, await this.configs.read(row.rootDir));
  }
}
