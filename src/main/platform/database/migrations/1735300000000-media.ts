import type { MigrationInterface, QueryRunner } from 'typeorm';

// Видео-конвейер: сгенерированные ассеты эпизодов (с ценой — для бюджета) и публикации роликов со статистикой
export class Media1735300000000 implements MigrationInterface {
  public readonly name = 'Media1735300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "media_assets" (
      "id" varchar PRIMARY KEY NOT NULL,
      "project_id" varchar NOT NULL REFERENCES "projects" ("id") ON DELETE CASCADE,
      "item_id" varchar,
      "iteration_id" varchar,
      "episode" varchar NOT NULL,
      "kind" varchar NOT NULL,
      "provider" varchar NOT NULL,
      "model" varchar NOT NULL,
      "prompt" text NOT NULL,
      "path" varchar,
      "cost_usd" real NOT NULL DEFAULT (0),
      "status" varchar NOT NULL,
      "error" text,
      "created_at" varchar NOT NULL
    )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_media_assets_project" ON "media_assets" ("project_id", "created_at")`,
    );
    await queryRunner.query(`CREATE TABLE "publications" (
      "id" varchar PRIMARY KEY NOT NULL,
      "project_id" varchar NOT NULL REFERENCES "projects" ("id") ON DELETE CASCADE,
      "item_id" varchar,
      "episode" varchar NOT NULL,
      "series" varchar,
      "channel" varchar NOT NULL,
      "platform" varchar NOT NULL,
      "video_path" varchar NOT NULL,
      "title" text NOT NULL,
      "status" varchar NOT NULL,
      "remote_id" varchar,
      "url" varchar,
      "error" text,
      "scheduled_at" varchar NOT NULL,
      "published_at" varchar,
      "views" integer,
      "likes" integer,
      "comments" integer,
      "stats_at" varchar,
      "created_at" varchar NOT NULL
    )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_publications_project" ON "publications" ("project_id", "scheduled_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_publications_project"`);
    await queryRunner.query(`DROP TABLE "publications"`);
    await queryRunner.query(`DROP INDEX "IDX_media_assets_project"`);
    await queryRunner.query(`DROP TABLE "media_assets"`);
  }
}
