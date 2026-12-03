/**
 * GET /api/health
 * フェーズ1の動作確認用。Worker → D1 → Drizzle が全部つながっているかを確かめる。
 */
import type { HealthResponse } from "@app/shared";
import { Hono } from "hono";
import { posts, users } from "../db/schema";
import type { AppEnv } from "../types";

export const healthRoute = new Hono<AppEnv>().get("/", async (c) => {
  const db = c.get("db");

  // db.$count は SELECT count(*) を発行する。2つのクエリは並列に実行する
  const [userCount, postCount] = await Promise.all([db.$count(users), db.$count(posts)]);

  const body: HealthResponse = {
    ok: true,
    db: { users: userCount, posts: postCount },
    now: Date.now(),
  };
  return c.json(body);
});
