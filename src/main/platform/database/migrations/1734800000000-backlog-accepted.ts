import type { MigrationInterface, QueryRunner } from 'typeorm';

// Коммиты, до которых задачу уже смотрел продакт-менеджер: повторная сдача показывает ему только новые
export class BacklogAccepted1734800000000 implements MigrationInterface {
  public readonly name = 'BacklogAccepted1734800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "backlog_items" ADD COLUMN "accepted" text NOT NULL DEFAULT '{}'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "backlog_items" DROP COLUMN "accepted"`);
  }
}
