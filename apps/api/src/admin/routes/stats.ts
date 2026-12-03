/** GET /api/admin/stats — ダッシュボードの数字 */
import { and, count, eq, gte, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { comments, posts, users } from "../../db/schema";
import type { AdminEnv } from "../types";

export const statsRoute = new Hono<AdminEnv>().get("/", async (c) => {
  const db = c.get("db");
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);

  // 5つの集計を1回の通信で実行する
  const [[u], [banned], [p], [p24], [cm]] = await db.batch([
    db.select({ n: count() }).from(users),
    db.select({ n: count() }).from(users).where(eq(users.status, "banned")),
    db.select({ n: count() }).from(posts).where(isNull(posts.deletedAt)),
    db
      .select({ n: count() })
      .from(posts)
      .where(and(isNull(posts.deletedAt), gte(posts.createdAt, since))),
    db.select({ n: count() }).from(comments).where(isNull(comments.deletedAt)),
  ]);

  return c.json(
    {
      users: u?.n ?? 0,
      bannedUsers: banned?.n ?? 0,
      posts: p?.n ?? 0,
      postsLast24h: p24?.n ?? 0,
      comments: cm?.n ?? 0,
    },
    200,
  );
});
