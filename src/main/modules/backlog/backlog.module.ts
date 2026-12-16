import type { DataSource } from 'typeorm';

import type { EventBus } from '../../shared/event-bus';

import { BacklogService } from './application/backlog.service';
import { BacklogMarkdownPolicy } from './domain/backlog-markdown.policy';
import { TaskOrderPolicy } from './domain/task-order.policy';
import { BacklogFilesMigration } from './infrastructure/files/backlog-files.migration';
import { BacklogRepository } from './infrastructure/persistence/backlog.repository';

// Бэклог проекта в базе: задачи с требованиями и подзадачами, история сделанного и заблокированного
export function createBacklogModule(deps: { dataSource: DataSource; bus: EventBus }) {
  const markdown = new BacklogMarkdownPolicy();
  const service = new BacklogService(
    new BacklogRepository(deps.dataSource),
    markdown,
    new TaskOrderPolicy(),
    deps.bus,
  );
  return { service, markdown, migration: new BacklogFilesMigration(service) };
}

export type BacklogModule = ReturnType<typeof createBacklogModule>;
