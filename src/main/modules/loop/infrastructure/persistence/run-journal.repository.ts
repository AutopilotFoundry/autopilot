import type { DataSource, Repository } from 'typeorm';

import type { ActiveRun, RunJournalPort } from '../../application/ports/run-journal.port';
import { LoopRunOrmEntity } from './loop-run-orm.entity';

export class RunJournalRepository implements RunJournalPort {
  private readonly repository: Repository<LoopRunOrmEntity>;

  public constructor(dataSource: DataSource) {
    this.repository = dataSource.getRepository(LoopRunOrmEntity);
  }

  public async save(run: ActiveRun): Promise<void> {
    await this.repository.save({
      projectId: run.projectId,
      branch: run.branch,
      startedAt: run.startedAt,
      iterations: run.spending.iterations,
      costUsd: run.spending.costUsd,
    });
  }

  public async remove(projectId: string): Promise<void> {
    await this.repository.delete({ projectId });
  }

  public async list(): Promise<ActiveRun[]> {
    const rows = await this.repository.find();
    return rows.map((row) => ({
      projectId: row.projectId,
      branch: row.branch,
      startedAt: row.startedAt,
      spending: { iterations: row.iterations, costUsd: row.costUsd },
    }));
  }
}
