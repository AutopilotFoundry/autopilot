import type { DataSource } from 'typeorm';

import type { Clock } from '../../shared/clock';
import type { EventBus } from '../../shared/event-bus';
import type { Project } from '../project';

import { PublishService } from './application/publish.service';
import { PublishSchedulePolicy } from './domain/publish-schedule.policy';
import { PublicationRepository } from './infrastructure/persistence/publication.repository';
import { InstagramPublisher } from './infrastructure/platforms/instagram.publisher';
import { TiktokPublisher } from './infrastructure/platforms/tiktok.publisher';
import { YoutubePublisher } from './infrastructure/platforms/youtube.publisher';

export interface PublishModuleDeps {
  dataSource: DataSource;
  projects: { get(projectId: string): Promise<Project>; list(): Promise<Project[]> };
  secrets: { secret(name: string): string | null };
  bus: EventBus;
  clock: Clock;
}

// Сборка модуля публикации: адаптеры площадок, расписание, статистика
export function createPublishModule(deps: PublishModuleDeps) {
  const service = new PublishService({
    repository: new PublicationRepository(deps.dataSource),
    publishers: [new YoutubePublisher(), new TiktokPublisher(), new InstagramPublisher()],
    policy: new PublishSchedulePolicy(),
    projects: deps.projects,
    secrets: deps.secrets,
    bus: deps.bus,
    clock: deps.clock,
  });
  return {
    service,
    stats: { summary: (projectId: string) => service.summary(projectId) },
    // Сводка статистики в памяти собирается при старте: промпт планирования видит её с первой итерации
    async start(): Promise<void> {
      await service.start();
      for (const project of await deps.projects.list())
        if (project.maybeConfig?.kind === 'content') await service.refreshSummary(project.id);
    },
  };
}

export type PublishModule = ReturnType<typeof createPublishModule>;
