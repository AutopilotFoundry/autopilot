import type { MigrationInterface, QueryRunner } from 'typeorm';

// Отчёты: отметка «просмотрено до» по проекту, кэш пересказов модели по содержимому выжимки
// и размеры файлов памяти цикла на старте итерации — по ним отчёт за любой период находит дописанное
export class Reports1734300000000 implements MigrationInterface {
  public readonly name = 'Reports1734300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" ADD COLUMN "file_marks" text`);
    await queryRunner.query(`CREATE TABLE "report_marks" (
      "project_id" varchar PRIMARY KEY NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
      "seen_to" varchar NOT NULL
    )`);
    await queryRunner.query(`CREATE TABLE "report_summaries" (
      "digest_hash" varchar PRIMARY KEY NOT NULL,
      "project_id" varchar NOT NULL REFERENCES "projects"("id") ON DELETE CASCADE,
      "text" text NOT NULL,
      "model" varchar NOT NULL,
      "cost_usd" real,
      "created_at" varchar NOT NULL
    )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_report_summaries_project_id" ON "report_summaries" ("project_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "report_summaries"`);
    await queryRunner.query(`DROP TABLE "report_marks"`);
    await queryRunner.query(`ALTER TABLE "iterations" DROP COLUMN "file_marks"`);
  }
}
