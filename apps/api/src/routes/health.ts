/**
 * GET /api/health
 * 動作確認用。Worker → D1 → Drizzle が全部つながっているかを確かめる。
 *
 * ログインなしで誰でも呼べるので、ユーザー数・投稿数などは返さない(2026-12-05 に件数を外した)。
 * DB への問い合わせに失敗すれば例外になり 500 が返るので、200 なら DB までつながっている。
 */
import type { HealthResponse } from "@app/shared";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "../types";

export const healthRoute = new Hono<AppEnv>().get("/", async (c) => {
  const db = c.get("db");

  // テーブルを読まない最小の問い合わせ。D1 に届いて返事が来ることだけを確かめる
  await db.run(sql`select 1`);

  const body: HealthResponse = { ok: true, now: Date.now() };
  return c.json(body);
});
