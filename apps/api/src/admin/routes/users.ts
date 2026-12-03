/**
 * GET   /api/admin/users?q=&cursor=  ユーザーの検索・一覧(新しい順)
 * PATCH /api/admin/users/:id         BAN / BAN 解除({ status: "banned" | "active" })
 */
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { posts, users } from "../../db/schema";
import { validate } from "../../lib/validator";
import { containsText, insertAdminLog } from "../lib";
import type { AdminEnv } from "../types";

const PAGE_SIZE = 50;

const listQuery = z.object({
  q: z.string().trim().max(50).optional(),
  cursor: z.string().optional(),
});

const patchBody = z.object({ status: z.enum(["active", "banned"]) });

export const usersRoute = new Hono<AdminEnv>()
  .get("/", validate("query", listQuery), async (c) => {
    const { q, cursor } = c.req.valid("query");
    const rows = await c
      .get("db")
      .select({
        id: users.id,
        name: users.name,
        status: users.status,
        createdAt: users.createdAt,
        lastSeenAt: users.lastSeenAt,
        // 相関サブクエリ: ユーザー1人ごとに、そのユーザーの投稿数を数える。
        // 注意: Drizzle は単一テーブルの SELECT では列名をテーブル名なしで出力する("id")。
        // サブクエリの中で "id" と書くと内側の posts.id を指してしまうので、
        // 外側の users.id は "users"."id" とテーブル名付きで書く。
        postCount: sql<number>`(SELECT count(*) FROM ${posts} AS p WHERE p.user_id = "users"."id" AND p.deleted_at IS NULL)`,
      })
      .from(users)
      .where(
        and(q ? containsText(users.name, q) : undefined, cursor ? lt(users.id, cursor) : undefined),
      )
      .orderBy(desc(users.id))
      .limit(PAGE_SIZE + 1);

    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
    return c.json(
      {
        items: page.map((u) => ({
          ...u,
          createdAt: u.createdAt.getTime(),
          lastSeenAt: u.lastSeenAt.getTime(),
        })),
        nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
      },
      200,
    );
  })

  .patch("/:id", validate("json", patchBody), async (c) => {
    const id = c.req.param("id");
    const { status } = c.req.valid("json");
    const db = c.get("db");

    const user = await db.select({ id: users.id }).from(users).where(eq(users.id, id)).get();
    if (!user) return c.json({ error: "not_found" as const }, 404);

    // 操作とログを同じトランザクションで
    await db.batch([
      db.update(users).set({ status }).where(eq(users.id, id)),
      insertAdminLog(db, c.get("adminEmail"), status === "banned" ? "ban_user" : "unban_user", id),
    ]);
    return c.json({ id, status }, 200);
  });
