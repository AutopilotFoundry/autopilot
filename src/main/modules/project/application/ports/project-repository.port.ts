import type { Project } from '../../domain/project.entity';

// Реестр подключённых папок. Конфигурация каждого проекта читается из его папки вместе с записью
export interface ProjectRepositoryPort {
  list(): Promise<Project[]>;
  findById(projectId: string): Promise<Project | null>;
  findByRoot(rootDir: string): Promise<Project | null>;
  add(rootDir: string): Promise<Project>;
  remove(projectId: string): Promise<void>;
}
