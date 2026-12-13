import type { MigrationInterface, QueryRunner } from 'typeorm';

// Устойчивость цикла: запуск, который надо продолжить после падения приложения, и процесс агента итерации,
// чтобы убрать его, если приложение упало раньше него
export class LoopResilience1734200000000 implements MigrationInterface {
  public readonly name = 'LoopResilience1734200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "loop_runs" (
      "project_id" varchar PRIMARY KEY NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
      "branch" varchar,
      "started_at" varchar NOT NULL,
      "iterations" integer NOT NULL DEFAULT 0,
      "cost_usd" real NOT NULL DEFAULT 0
    )`);
    await queryRunner.query(`ALTER TABLE "iterations" ADD COLUMN "agent_pid" integer`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" DROP COLUMN "agent_pid"`);
    await queryRunner.query(`DROP TABLE "loop_runs"`);
  }
}
