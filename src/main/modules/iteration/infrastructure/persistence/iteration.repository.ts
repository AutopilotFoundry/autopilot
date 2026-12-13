import type { DataSource, Repository } from 'typeorm';
import { Between, Brackets, LessThan } from 'typeorm';

import type { IterationCounts, IterationPageQuery, StatsSummary } from '@shared/api';
import { ITERATION_OUTCOMES } from '@shared/loop';
import type { IterationOutcome, IterationRecord, IterationReview } from '@shared/loop';

import type { IterationRepositoryPort } from '../../application/ports/iteration-repository.port';
import type { FileMarks, Iteration } from '../../domain/iteration.entity';

import { IterationOrmEntity } from './iteration-orm.entity';
import { IterationMapper } from './iteration.mapper';

interface StatsRow {
  iterations: number | null;
  committed: number | null;
  rolledBack: number | null;
  empty: number | null;
  cost: number | null;
  commits: number | null;
}

export class IterationRepository implements IterationRepositoryPort {
  private readonly repository: Repository<IterationOrmEntity>;

  public constructor(private readonly dataSource: DataSource) {
    this.repository = dataSource.getRepository(IterationOrmEntity);
  }

  public async save(iteration: Iteration): Promise<void> {
    await this.repository.save(
      IterationMapper.toPersistence(iteration.snapshot(), iteration.agentPid, iteration.fileMarks),
    );
  }

  public async saveMany(records: IterationRecord[]): Promise<void> {
    await this.dataSource.transaction(async manager => {
      await manager.save(records.map(record => IterationMapper.toPersistence(record, null)));
    });
  }

  public async findById(iterationId: string): Promise<IterationRecord | null> {
    const row = await this.repository.findOneBy({ id: iterationId });
    return row ? IterationMapper.toRecord(row) : null;
  }

  public async setReview(iterationId: string, review: IterationReview): Promise<IterationRecord> {
    await this.repository.update({ id: iterationId }, { review: JSON.stringify(review) });
    const row = await this.repository.findOneByOrFail({ id: iterationId });
    return IterationMapper.toRecord(row);
  }

  public async list(
    projectId: string,
    limit: number,
    before: number | null,
  ): Promise<IterationRecord[]> {
    const rows = await this.repository.find({
      where: before === null ? { projectId } : { projectId, number: LessThan(before) },
      order: { number: 'DESC' },
      take: limit,
    });
    return rows.map(row => IterationMapper.toRecord(row));
  }

  public async page(
    query: IterationPageQuery,
  ): Promise<{ items: IterationRecord[]; total: number }> {
    const builder = this.repository
      .createQueryBuilder('iteration')
      .where('iteration.projectId = :projectId', { projectId: query.projectId })
      .orderBy('iteration.number', 'DESC')
      .skip(query.offset)
      .take(query.limit);
    if (query.outcome !== null)
      builder.andWhere('iteration.outcome = :outcome', { outcome: query.outcome });
    const needle = query.query.trim();
    if (needle) {
      // Коммиты лежат JSON текстом: поиск по нему находит и тему, и sha. LIKE в SQLite без учёта регистра только для латиницы
      const like = `%${needle.replace(/[\\%_]/g, char => `\\${char}`)}%`;
      const number = Number(needle.replace(/^№/, ''));
      builder.andWhere(
        new Brackets(where => {
          where
            .where("iteration.task LIKE :like ESCAPE '\\'", { like })
            .orWhere("iteration.commits LIKE :like ESCAPE '\\'", { like });
          if (Number.isInteger(number) && number > 0)
            where.orWhere('iteration.number = :number', { number });
        }),
      );
    }
    const [rows, total] = await builder.getManyAndCount();
    return { items: rows.map(row => IterationMapper.toRecord(row)), total };
  }

  public async counts(projectId: string): Promise<IterationCounts> {
    const rows = await this.repository
      .createQueryBuilder('iteration')
      .select('iteration.outcome', 'outcome')
      .addSelect('COUNT(*)', 'count')
      .where('iteration.projectId = :projectId', { projectId })
      .groupBy('iteration.outcome')
      .getRawMany<{ outcome: string; count: number | string }>();
    const counts: IterationCounts = {
      running: 0,
      committed: 0,
      'backlog-updated': 0,
      empty: 0,
      'rolled-back': 0,
      interrupted: 0,
      total: 0,
    };
    for (const row of rows) {
      const outcome = ITERATION_OUTCOMES.find(
        (item): item is IterationOutcome => item === row.outcome,
      );
      if (!outcome) continue;
      counts[outcome] = Number(row.count);
      counts.total += Number(row.count);
    }
    return counts;
  }

  public async between(
    projectId: string,
    from: string,
    to: string,
  ): Promise<{ record: IterationRecord; marks: FileMarks | null }[]> {
    const rows = await this.repository.find({
      where: { projectId, startedAt: Between(from, to) },
      order: { number: 'ASC' },
    });
    return rows.map(row => ({
      record: IterationMapper.toRecord(row),
      marks: IterationMapper.marks(row),
    }));
  }

  public async latest(projectId: string): Promise<IterationRecord | null> {
    const row = await this.repository.findOne({ where: { projectId }, order: { number: 'DESC' } });
    return row ? IterationMapper.toRecord(row) : null;
  }

  public async maxNumber(projectId: string): Promise<number> {
    const max = await this.repository.maximum('number', { projectId });
    return max ?? 0;
  }

  // Сводка через QueryBuilder: условные суммы и длина JSON списка коммитов не выражаются find-опциями
  public async stats(projectId: string, since: string | null): Promise<StatsSummary> {
    const query = this.repository
      .createQueryBuilder('iteration')
      .select('COUNT(*)', 'iterations')
      .addSelect(`SUM(iteration.outcome = 'committed')`, 'committed')
      .addSelect(`SUM(iteration.outcome = 'rolled-back')`, 'rolledBack')
      .addSelect(`SUM(iteration.outcome = 'empty')`, 'empty')
      .addSelect('SUM(iteration.costUsd)', 'cost')
      .addSelect('SUM(json_array_length(iteration.commits))', 'commits')
      .where('iteration.projectId = :projectId', { projectId });
    if (since !== null) query.andWhere('iteration.startedAt >= :since', { since });
    const row = await query.getRawOne<StatsRow>();
    return {
      iterations: row?.iterations ?? 0,
      committed: row?.committed ?? 0,
      rolledBack: row?.rolledBack ?? 0,
      empty: row?.empty ?? 0,
      costUsd: row?.cost ?? 0,
      commits: row?.commits ?? 0,
    };
  }

  public async findRunning(): Promise<Iteration[]> {
    const rows = await this.repository.findBy({ outcome: 'running' });
    return rows.map(row => IterationMapper.toDomain(row));
  }
}
