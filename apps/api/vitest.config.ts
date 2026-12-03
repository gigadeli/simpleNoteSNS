/**
 * API のテスト設定。
 *
 * @cloudflare/vitest-plugin を使うと、テストが Node.js ではなく
 * 本番と同じ Workers ランタイム(workerd)の中で動く。
 * D1 も wrangler.jsonc の設定どおりに用意され、テストごとに中身がリセットされる。
 */
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  // マイグレーションの SQL を Node.js 側で読み、テスト用バインディングとして Worker に渡す
  const migrations = await readD1Migrations("./migrations");

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Secret はテスト用の値を入れる(.dev.vars がない CI でも動くように)
            TRACE_SECRET: "test-trace-secret",
            TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
          },
        },
      }),
    ],
    test: {
      // 各テストファイルの前に実行する(空の D1 にテーブルを作る)
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
