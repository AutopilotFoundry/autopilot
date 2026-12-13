import type { DataSource } from 'typeorm';

import { IterationRepository } from './infrastructure/persistence/iteration.repository';

// История итераций: цикл пишет её, интерфейс и перенос читают
export function createIterationModule(dataSource: DataSource) {
  return { repository: new IterationRepository(dataSource) };
}

export type IterationModule = ReturnType<typeof createIterationModule>;
