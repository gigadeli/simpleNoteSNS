/**
 * drizzle-kit の設定。
 * `pnpm db:generate` を実行すると、src/db/schema.ts と前回のスナップショットの差分から
 * migrations/ に SQL ファイルが作られる。
 * 適用は wrangler(`pnpm db:migrate:local`)に任せる。
 */
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./migrations",
});
