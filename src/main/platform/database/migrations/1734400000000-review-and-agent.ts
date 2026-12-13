import type { MigrationInterface, QueryRunner } from 'typeorm';

// Ревью итерации человеком (решение, комментарий, время — JSON) и агент, который на деле работал
export class ReviewAndAgent1734400000000 implements MigrationInterface {
  public readonly name = 'ReviewAndAgent1734400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" ADD COLUMN "review" text`);
    await queryRunner.query(`ALTER TABLE "iterations" ADD COLUMN "agent" varchar`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" DROP COLUMN "agent"`);
    await queryRunner.query(`ALTER TABLE "iterations" DROP COLUMN "review"`);
  }
}
