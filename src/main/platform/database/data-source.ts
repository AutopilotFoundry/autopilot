import { DataSource } from 'typeorm';

import {
  BacklogEditOrmEntity,
  BacklogItemOrmEntity,
  SubtaskOrmEntity,
} from '../../modules/backlog';
import { IterationOrmEntity } from '../../modules/iteration';
import { LoopRunOrmEntity } from '../../modules/loop';
import { MediaAssetOrmEntity } from '../../modules/media';
import { ProjectOrmEntity } from '../../modules/project';
import { PublicationOrmEntity } from '../../modules/publish';
import { ReportMarkOrmEntity, ReportSummaryOrmEntity } from '../../modules/report';
import { SettingOrmEntity } from '../../modules/settings';

import { InitialSchema1734100000000 } from './migrations/1734100000000-initial-schema';
import { LoopResilience1734200000000 } from './migrations/1734200000000-loop-resilience';
import { Reports1734300000000 } from './migrations/1734300000000-reports';
import { ReviewAndAgent1734400000000 } from './migrations/1734400000000-review-and-agent';
import { IterationPages1734500000000 } from './migrations/1734500000000-iteration-pages';
import { IterationUsage1734600000000 } from './migrations/1734600000000-iteration-usage';
import { Backlog1734700000000 } from './migrations/1734700000000-backlog';
import { BacklogAccepted1734800000000 } from './migrations/1734800000000-backlog-accepted';
import { IterationWork1734900000000 } from './migrations/1734900000000-iteration-work';
import { BacklogOrder1735000000000 } from './migrations/1735000000000-backlog-order';
import { BacklogEdits1735100000000 } from './migrations/1735100000000-backlog-edits';
import { HumanCheck1735200000000 } from './migrations/1735200000000-human-check';
import { Media1735300000000 } from './migrations/1735300000000-media';

// Локальная база приложения: реестр проектов, история итераций, журнал запусков и настройки.
// Схема меняется только миграциями, они применяются при старте
export async function openDatabase(file: string): Promise<DataSource> {
  const dataSource = new DataSource({
    type: 'better-sqlite3',
    database: file,
    entities: [
      ProjectOrmEntity,
      IterationOrmEntity,
      LoopRunOrmEntity,
      SettingOrmEntity,
      ReportMarkOrmEntity,
      ReportSummaryOrmEntity,
      BacklogItemOrmEntity,
      SubtaskOrmEntity,
      BacklogEditOrmEntity,
      MediaAssetOrmEntity,
      PublicationOrmEntity,
    ],
    migrations: [
      InitialSchema1734100000000,
      LoopResilience1734200000000,
      Reports1734300000000,
      ReviewAndAgent1734400000000,
      IterationPages1734500000000,
      IterationUsage1734600000000,
      Backlog1734700000000,
      BacklogAccepted1734800000000,
      IterationWork1734900000000,
      BacklogOrder1735000000000,
      BacklogEdits1735100000000,
      HumanCheck1735200000000,
      Media1735300000000,
    ],
    migrationsTableName: 'migrations',
    synchronize: false,
    prepareDatabase: (db: { pragma: (statement: string) => unknown }) => {
      db.pragma('journal_mode = WAL');
      db.pragma('foreign_keys = ON');
    },
  });
  await dataSource.initialize();
  await dataSource.runMigrations({ transaction: 'each' });
  return dataSource;
}
