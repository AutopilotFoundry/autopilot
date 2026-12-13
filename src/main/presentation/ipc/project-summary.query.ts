import type { ProjectDetails, ProjectSummary } from '@shared/api';
import { parseBacklog } from '@shared/backlog';

import type { IterationRepositoryPort } from '../../modules/iteration';
import type { LoopSupervisor } from '../../modules/loop';
import type { LoopFilesPort, Project, ProjectService } from '../../modules/project';

// Сводка проекта для окна: состояние цикла, последняя итерация и бэклог. Собирается из трёх модулей на границе,
// чтобы модули не зависели друг от друга ради отображения
export class ProjectSummaryQuery {
  public constructor(
    private readonly projects: ProjectService,
    private readonly files: LoopFilesPort,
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
    const [backlog, lastIteration] = await Promise.all([
      project.maybeConfig
        ? this.files.read(project, 'backlog')
        : Promise.resolve({ content: '', mtimeMs: null }),
      this.iterations.latest(project.id),
    ]);
    const open = parseBacklog(backlog.content).filter(task => task.mark === 'open');
    return {
      id: project.id,
      name: project.name,
      rootDir: project.rootDir,
      status: this.loops.status(project.id),
      lastIteration,
      openTasks: open.length,
      nextTask: open[0]?.title ?? null,
      configError: project.configError,
    };
  }
}
