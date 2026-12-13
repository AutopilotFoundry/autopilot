import type { MigrationInterface, QueryRunner } from 'typeorm';

// Индекс для страниц истории с фильтром по итогу: проект, итог и номер в порядке выборки
export class IterationPages1734500000000 implements MigrationInterface {
  public readonly name = 'IterationPages1734500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_iterations_project_outcome_number" ON "iterations" ("project_id", "outcome", "number")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_iterations_project_outcome_number"`);
  }
}
