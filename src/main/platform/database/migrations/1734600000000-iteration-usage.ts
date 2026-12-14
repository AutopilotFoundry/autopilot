import type { MigrationInterface, QueryRunner } from 'typeorm';

// Расход токенов итерации по моделям (JSON): вход, выход, кэш, стоимость, пик контекста
export class IterationUsage1734600000000 implements MigrationInterface {
  public readonly name = 'IterationUsage1734600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" ADD COLUMN "usage" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" DROP COLUMN "usage"`);
  }
}
