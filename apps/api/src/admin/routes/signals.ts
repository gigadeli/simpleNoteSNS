/**
 * BAN の目印(フェーズ7)
 *   GET    /api/admin/signals       一覧(新しい順。期限切れを含む)
 *   DELETE /api/admin/signals/:id   1件消す(巻き込みが起きている目印を外すときなど)
 */
import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { banSignals, users } from "../../db/schema";
import { insertAdminLog } from "../lib";
import type { AdminEnv } from "../types";

export const signalsRoute = new Hono<AdminEnv>()
  .get("/", async (c) => {
    const rows = await c
      .get("db")
      .select({
        id: banSignals.id,
        kind: banSignals.kind,
        value: banSignals.value,
        createdBy: banSignals.createdBy,
        createdAt: banSignals.createdAt,
        expiresAt: banSignals.expiresAt,
        source: { id: users.id, name: users.name },
      })
      .from(banSignals)
      .innerJoin(users, eq(banSignals.sourceUserId, users.id))
      .orderBy(desc(banSignals.id))
      .limit(200);
    return c.json(
      {
        items: rows.map((r) => ({
          ...r,
          // ハッシュは先頭だけ(端末 ID はそのまま)
          value: r.kind === "device" ? r.value : r.value.slice(0, 12),
          createdAt: r.createdAt.getTime(),
          expiresAt: r.expiresAt?.getTime() ?? null,
        })),
      },
      200,
    );
  })
  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    const db = c.get("db");
    const found = await db
      .select({ id: banSignals.id })
      .from(banSignals)
      .where(eq(banSignals.id, id))
      .get();
    if (!found) return c.json({ error: "not_found" as const }, 404);
    await db.batch([
      db.delete(banSignals).where(eq(banSignals.id, id)),
      insertAdminLog(db, c.get("adminEmail"), "delete_signal", id),
    ]);
    return c.body(null, 204);
  });
