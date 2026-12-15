import type { MigrationInterface, QueryRunner } from 'typeorm';

// Над какой задачей и подзадачей шла итерация, JSON снимком на старте: «Ход» показывает подзадачу и её задачу
export class IterationWork1734900000000 implements MigrationInterface {
  public readonly name = 'IterationWork1734900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" ADD COLUMN "work" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "iterations" DROP COLUMN "work"`);
  }
}
