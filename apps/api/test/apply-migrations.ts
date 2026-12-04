/**
 * 各テストファイルの前に実行されるセットアップ。
 * 1. 空の D1 にマイグレーションを適用してテーブルを作る
 * 2. テストごとに全テーブルを空にする(前のテストのデータが次に残らないように)
 */
import { applyD1Migrations, env } from "cloudflare:test";
import { beforeEach } from "vitest";
import { installFetchMock } from "./fetch-mock";

await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);

// 外部キーで参照している側(子)から先に消す
const TABLES = [
  "ban_signals",
  "user_traces",
  "admin_logs",
  "comments",
  "reactions",
  "post_images",
  "posts",
  "sessions",
  "users",
];

beforeEach(async () => {
  // 外部への fetch(Access の公開鍵など)を差し替える。テストファイル側の afterEach で
  // vi.restoreAllMocks() されても、次のテストの前にここで入れ直される
  installFetchMock();
  await env.DB.batch(TABLES.map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
});
