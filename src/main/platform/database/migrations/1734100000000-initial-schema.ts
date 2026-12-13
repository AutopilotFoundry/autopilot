import type { MigrationInterface, QueryRunner } from 'typeorm';

// Схема первой версии. IF NOT EXISTS — база, созданная до перехода на TypeORM, принимается как есть
export class InitialSchema1734100000000 implements MigrationInterface {
  public readonly name = 'InitialSchema1734100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS "projects" (
      "id" varchar PRIMARY KEY NOT NULL,
      "root_dir" varchar NOT NULL UNIQUE,
      "created_at" varchar NOT NULL
    )`);
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS "iterations" (
      "id" varchar PRIMARY KEY NOT NULL,
      "project_id" varchar NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
      "number" integer NOT NULL,
      "kind" varchar NOT NULL,
      "task" text,
      "model" varchar NOT NULL,
      "effort" varchar NOT NULL,
      "branch" varchar,
      "started_at" varchar NOT NULL,
      "finished_at" varchar,
      "outcome" varchar NOT NULL,
      "fix_attempts" integer NOT NULL DEFAULT 0,
      "commits" text NOT NULL DEFAULT '[]',
      "reason" text,
      "failed_branch" varchar,
      "cost_usd" real,
      "turns" integer
    )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_iterations_project_number" ON "iterations" ("project_id", "number")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_iterations_outcome" ON "iterations" ("outcome")`,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "settings" ("key" varchar PRIMARY KEY NOT NULL, "value" text NOT NULL)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "settings"`);
    await queryRunner.query(`DROP TABLE "iterations"`);
    await queryRunner.query(`DROP TABLE "projects"`);
  }
}
