/** GET /api/admin/logs?cursor= — 管理操作のログ(新しい順) */
import { desc, lt } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { adminLogs } from "../../db/schema";
import { validate } from "../../lib/validator";
import type { AdminEnv } from "../types";

const PAGE_SIZE = 50;

export const logsRoute = new Hono<AdminEnv>().get(
  "/",
  validate("query", z.object({ cursor: z.string().optional() })),
  async (c) => {
    const { cursor } = c.req.valid("query");
    const rows = await c
      .get("db")
      .select()
      .from(adminLogs)
      .where(cursor ? lt(adminLogs.id, cursor) : undefined)
      .orderBy(desc(adminLogs.id))
      .limit(PAGE_SIZE + 1);
    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
    return c.json(
      {
        items: page.map((r) => ({ ...r, createdAt: r.createdAt.getTime() })),
        nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null,
      },
      200,
    );
  },
);
