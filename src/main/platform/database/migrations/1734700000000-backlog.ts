import type { MigrationInterface, QueryRunner } from 'typeorm';

// Бэклог в базе: задачи (возможности с требованиями и ходом приёмки) и их подзадачи. Подзадачи удаляются вместе
// с задачей; created_by и finished_by — итерация агента, чьи изменения отменяет её откат
export class Backlog1734700000000 implements MigrationInterface {
  public readonly name = 'Backlog1734700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "backlog_items" (
      "id" varchar PRIMARY KEY NOT NULL,
      "project_id" varchar NOT NULL REFERENCES "projects" ("id") ON DELETE CASCADE,
      "title" text NOT NULL,
      "body" text NOT NULL DEFAULT '',
      "tags" text NOT NULL DEFAULT '[]',
      "status" varchar NOT NULL,
      "origin" varchar NOT NULL,
      "position" integer NOT NULL,
      "note" text,
      "specced" boolean NOT NULL DEFAULT 0,
      "goal" text NOT NULL DEFAULT '',
      "requirements" text NOT NULL DEFAULT '[]',
      "out_of_scope" text NOT NULL DEFAULT '[]',
      "branch" varchar,
      "review_returns" integer NOT NULL DEFAULT 0,
      "pm_returns" integer NOT NULL DEFAULT 0,
      "last_returned" text NOT NULL DEFAULT '[]',
      "bases" text NOT NULL DEFAULT '{}',
      "reviewed" text NOT NULL DEFAULT '{}',
      "created_at" varchar NOT NULL,
      "finished_at" varchar,
      "created_by" varchar,
      "finished_by" varchar
    )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_items_project_status_position" ON "backlog_items" ("project_id", "status", "position")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_items_created_by" ON "backlog_items" ("created_by")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_items_finished_by" ON "backlog_items" ("finished_by")`,
    );
    await queryRunner.query(`CREATE TABLE "backlog_subtasks" (
      "id" varchar PRIMARY KEY NOT NULL,
      "item_id" varchar NOT NULL REFERENCES "backlog_items" ("id") ON DELETE CASCADE,
      "title" text NOT NULL,
      "body" text NOT NULL DEFAULT '',
      "tags" text NOT NULL DEFAULT '[]',
      "status" varchar NOT NULL,
      "origin" varchar NOT NULL,
      "position" integer NOT NULL,
      "note" text,
      "created_at" varchar NOT NULL,
      "finished_at" varchar,
      "created_by" varchar,
      "finished_by" varchar
    )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_subtasks_item_position" ON "backlog_subtasks" ("item_id", "position")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_subtasks_created_by" ON "backlog_subtasks" ("created_by")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_subtasks_finished_by" ON "backlog_subtasks" ("finished_by")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "backlog_subtasks"`);
    await queryRunner.query(`DROP TABLE "backlog_items"`);
  }
}
