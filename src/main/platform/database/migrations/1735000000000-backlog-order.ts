import type { MigrationInterface, QueryRunner } from 'typeorm';

// Порядок задач («после задачи X») и состояние слияния ветки задачи при параллельной работе
export class BacklogOrder1735000000000 implements MigrationInterface {
  public readonly name = 'BacklogOrder1735000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "backlog_items" ADD COLUMN "after" text NOT NULL DEFAULT '[]'`,
    );
    await queryRunner.query(`ALTER TABLE "backlog_items" ADD COLUMN "merge_state" varchar`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "backlog_items" DROP COLUMN "merge_state"`);
    await queryRunner.query(`ALTER TABLE "backlog_items" DROP COLUMN "after"`);
  }
}
