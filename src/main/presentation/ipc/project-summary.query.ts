import type { ProjectDetails, ProjectSummary } from '@shared/api';

import type { BacklogService } from '../../modules/backlog';
import type { IterationRepositoryPort } from '../../modules/iteration';
import type { LoopSupervisor } from '../../modules/loop';
import type { Project, ProjectService } from '../../modules/project';

// Сводка проекта для окна: состояние цикла, последняя итерация и бэклог. Собирается из модулей на границе,
// чтобы модули не зависели друг от друга ради отображения
export class ProjectSummaryQuery {
  public constructor(
    private readonly projects: ProjectService,
    private readonly backlog: BacklogService,
    private readonly iterations: IterationRepositoryPort,
    private readonly loops: LoopSupervisor,
  ) {}

  public async list(): Promise<ProjectSummary[]> {
    const projects = await this.projects.list();
    return Promise.all(projects.map(project => this.summary(project)));
  }

  public async details(projectId: string): Promise<ProjectDetails> {
    const project = await this.projects.get(projectId);
    return {
      ...(await this.summary(project)),
      config: project.maybeConfig,
      loopDir: project.loopDir,
    };
  }

  private async summary(project: Project): Promise<ProjectSummary> {
    // Следующая — первая готовая задача: ждущая предшественниц не начнётся, даже если стоит выше
    const [{ items: ready, waiting }, lastIteration] = await Promise.all([
      this.backlog.ready(project.id),
      this.iterations.latest(project.id),
    ]);
    return {
      id: project.id,
      name: project.name,
      rootDir: project.rootDir,
      status: this.loops.status(project.id),
      lastIteration,
      openTasks: ready.length + waiting,
      nextTask: ready[0] ? { id: ready[0].id, title: ready[0].title } : null,
      configError: project.configError,
    };
  }
}
