import type { MigrationInterface, QueryRunner } from 'typeorm';

// Проверка сделанной задачи человеком: ждёт его решения или принята
export class HumanCheck1735200000000 implements MigrationInterface {
  public readonly name = 'HumanCheck1735200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "backlog_items" ADD COLUMN "human_check" varchar`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "backlog_items" DROP COLUMN "human_check"`);
  }
}
