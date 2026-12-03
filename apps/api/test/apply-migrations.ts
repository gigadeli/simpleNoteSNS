/**
 * 各テストファイルの前に実行されるセットアップ。
 * 1. 空の D1 にマイグレーションを適用してテーブルを作る
 * 2. テストごとに全テーブルを空にする(前のテストのデータが次に残らないように)
 */
import { applyD1Migrations, env } from "cloudflare:test";
import { beforeEach } from "vitest";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// 外部キーで参照している側(子)から先に消す
const TABLES = ["admin_logs", "comments", "reactions", "post_images", "posts", "sessions", "users"];

beforeEach(async () => {
  await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});
