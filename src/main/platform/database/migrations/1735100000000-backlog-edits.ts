import type { MigrationInterface, QueryRunner } from 'typeorm';

// Правки стоящих задач агентом: прежние значения, чтобы откат итерации их вернул
export class BacklogEdits1735100000000 implements MigrationInterface {
  public readonly name = 'BacklogEdits1735100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "backlog_edits" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "project_id" varchar NOT NULL REFERENCES "projects" ("id") ON DELETE CASCADE,
      "iteration_id" varchar NOT NULL,
      "before" text NOT NULL,
      "created_at" varchar NOT NULL
    )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_backlog_edits_iteration" ON "backlog_edits" ("iteration_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_backlog_edits_iteration"`);
    await queryRunner.query(`DROP TABLE "backlog_edits"`);
  }
}
