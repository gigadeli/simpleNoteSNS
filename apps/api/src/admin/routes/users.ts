/**
 * GET    /api/admin/users?q=&ip=&flagged=&cursor=  ユーザーの検索・一覧(新しい順)
 * PATCH  /api/admin/users/:id                       BAN / BAN 解除
 *          { status: "banned", signals: ["device", "fp", ...] } … BAN して、選んだ種類の目印を作る
 *          { status: "active" }                                 … 解除して、目印と印を消す
 * GET    /api/admin/users/:id/traces                 痕跡と、痕跡が重なる別のアカウント(フェーズ7)
 */
import { and, desc, eq, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { banSignals, posts, users, userTraces } from "../../db/schema";
import { buildSignalInserts, deleteSignalsFrom, type SignalKind } from "../../lib/ban-signals";
import { canonicalIp, ipHmac } from "../../lib/trace";
import { validate } from "../../lib/validator";
import { containsText, insertAdminLog } from "../lib";
import type { AdminEnv } from "../types";

const PAGE_SIZE = 50;

const listQuery = z.object({
  q: z.string().trim().max(50).optional(),
  /** IP アドレスで検索(ハッシュ化してから痕跡と照合する) */
  ip: z.union([z.ipv4(), z.ipv6()]).optional(),
  /** "1" なら、印(自動 BAN・要確認)が付いたユーザーだけ */
  flagged: z.literal("1").optional(),
  cursor: z.string().optional(),
});

const SIGNAL_KINDS = ["device", "ip", "fp", "ip_net"] as const satisfies readonly SignalKind[];

const patchBody = z.object({
  status: z.enum(["active", "banned"]),
  /** BAN するとき、そのユーザーの痕跡からどの種類の目印を作るか */
  signals: z.array(z.enum(SIGNAL_KINDS)).max(4).default([]),
});

export const usersRoute = new Hono<AdminEnv>()
  .get("/", validate("query", listQuery), async (c) => {
    const { q, ip, flagged, cursor } = c.req.valid("query");
    const db = c.get("db");

    // IP で検索するときは、一般用 Worker と同じ秘密鍵で HMAC を取って照合する
    let ipHash: string | undefined;
    if (ip) {
      const secret = c.env.TRACE_SECRET;
      if (!secret) return c.json({ error: "trace_not_configured" as const }, 503);
      // 痕跡の IP は書き方をそろえてからハッシュ化している。入力も同じ形にしないと一致しない
      ipHash = await ipHmac(secret, canonicalIp(ip));
    }

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        status: users.status,
        flagReason: users.flagReason,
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
        and(
          q ? containsText(users.name, q) : undefined,
          ipHash
            ? inArray(
                users.id,
                db
                  .selectDistinct({ id: userTraces.userId })
                  .from(userTraces)
                  .where(eq(userTraces.ipHash, ipHash)),
              )
            : undefined,
          flagged ? isNotNull(users.flagReason) : undefined,
          cursor ? lt(users.id, cursor) : undefined,
        ),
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
    const { status, signals } = c.req.valid("json");
    const db = c.get("db");
    const adminEmail = c.get("adminEmail");

    const user = await db.select({ id: users.id }).from(users).where(eq(users.id, id)).get();
    if (!user) return c.json({ error: "not_found" as const }, 404);

    // 操作・ログ・目印を同じトランザクションで
    if (status === "banned") {
      const signalInserts = await buildSignalInserts(db, id, signals, adminEmail, new Date());
      await db.batch([
        db.update(users).set({ status }).where(eq(users.id, id)),
        insertAdminLog(db, adminEmail, "ban_user", id),
        ...signalInserts,
      ]);
    } else {
      // 解除するときは、印も消し、このユーザーから作った目印も消す
      await db.batch([
        db.update(users).set({ status, flagReason: null }).where(eq(users.id, id)),
        insertAdminLog(db, adminEmail, "unban_user", id),
        deleteSignalsFrom(db, id),
      ]);
    }
    const signalCount = await db.$count(banSignals, eq(banSignals.sourceUserId, id));
    return c.json({ id, status, signalCount }, 200);
  })

  .get("/:id/traces", async (c) => {
    const id = c.req.param("id");
    const db = c.get("db");

    const traces = await db
      .select()
      .from(userTraces)
      .where(eq(userTraces.userId, id))
      .orderBy(desc(userTraces.lastSeenAt))
      .limit(100);

    // このユーザーの痕跡と、値が1つでも重なる別のユーザーの痕跡を探す
    const pick = (key: "deviceId" | "ipHash" | "fpHash" | "ipNetHash") => [
      ...new Set(traces.map((t) => t[key]).filter((v): v is string => v !== null)),
    ];
    const devices = pick("deviceId");
    const ips = pick("ipHash");
    const fps = pick("fpHash");
    const nets = pick("ipNetHash");

    const conditions = [
      devices.length ? inArray(userTraces.deviceId, devices) : undefined,
      ips.length ? inArray(userTraces.ipHash, ips) : undefined,
      fps.length ? inArray(userTraces.fpHash, fps) : undefined,
      nets.length ? inArray(userTraces.ipNetHash, nets) : undefined,
    ].filter((x) => x !== undefined);

    const others =
      conditions.length === 0
        ? []
        : await db
            .select({
              trace: {
                deviceId: userTraces.deviceId,
                ipHash: userTraces.ipHash,
                fpHash: userTraces.fpHash,
                ipNetHash: userTraces.ipNetHash,
                lastSeenAt: userTraces.lastSeenAt,
              },
              user: {
                id: users.id,
                name: users.name,
                status: users.status,
                flagReason: users.flagReason,
              },
            })
            .from(userTraces)
            .innerJoin(users, eq(userTraces.userId, users.id))
            .where(and(ne(userTraces.userId, id), or(...conditions)))
            .limit(500);

    // ユーザーごとにまとめ、「どの種類で重なったか」を集める
    const deviceSet = new Set(devices);
    const ipSet = new Set(ips);
    const fpSet = new Set(fps);
    const netSet = new Set(nets);
    const related = new Map<
      string,
      { user: (typeof others)[number]["user"]; matches: Set<SignalKind>; lastSeenAt: number }
    >();
    for (const { trace, user } of others) {
      const entry = related.get(user.id) ?? { user, matches: new Set(), lastSeenAt: 0 };
      if (trace.deviceId && deviceSet.has(trace.deviceId)) entry.matches.add("device");
      if (ipSet.has(trace.ipHash)) entry.matches.add("ip");
      if (trace.fpHash && fpSet.has(trace.fpHash)) entry.matches.add("fp");
      if (netSet.has(trace.ipNetHash)) entry.matches.add("ip_net");
      entry.lastSeenAt = Math.max(entry.lastSeenAt, trace.lastSeenAt.getTime());
      related.set(user.id, entry);
    }

    // 強い一致(端末 ID)を持つ人ほど上に並べる
    const strength = (m: Set<SignalKind>) =>
      (m.has("device") ? 8 : 0) +
      (m.has("ip") ? 4 : 0) +
      (m.has("fp") ? 2 : 0) +
      (m.has("ip_net") ? 1 : 0);

    return c.json(
      {
        traces: traces.map((t) => ({
          id: t.id,
          ipMasked: t.ipMasked,
          country: t.country,
          asn: t.asn,
          asOrg: t.asOrg,
          userAgent: t.userAgent,
          acceptLanguage: t.acceptLanguage,
          // ハッシュは長いので、見分けられる程度に先頭だけ返す
          deviceId: t.deviceId,
          fpHash: t.fpHash?.slice(0, 12) ?? null,
          ipHash: t.ipHash.slice(0, 12),
          client: t.client,
          firstSeenAt: t.firstSeenAt.getTime(),
          lastSeenAt: t.lastSeenAt.getTime(),
          hits: t.hits,
        })),
        related: [...related.values()]
          .map((r) => ({ user: r.user, matches: [...r.matches], lastSeenAt: r.lastSeenAt }))
          .sort((a, b) => strength(new Set(b.matches)) - strength(new Set(a.matches))),
      },
      200,
    );
  });
