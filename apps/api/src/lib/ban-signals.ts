/**
 * BAN の目印(ban_signals)と、痕跡(user_traces)の照合(フェーズ7)。
 *
 * 管理者がユーザーを BAN するとき、そのユーザーの痕跡から「目印」を作っておく。
 * 以降、書き込みのたびに痕跡を照合し、一致したら次のように扱う。
 *
 *   | 目印の種類 | 一致したときの扱い                                              |
 *   |------------|-----------------------------------------------------------------|
 *   | device     | 自動で BAN(端末 ID が同じ = ほぼ同じブラウザ)                  |
 *   | ip         | 目印より後に作られたアカウントなら自動で BAN、前からいる人は要確認 |
 *   | fp         | 要確認の印だけ(同じ機種の別人がありうる)                        |
 *   | ip_net     | 要確認の印だけ(同じプロバイダーの別人が多い)                    |
 *
 * ip を「後から作られたアカウント」に限るのは、携帯回線などでは1つの IP を大勢で共有していて、
 * 前から普通に使っている人を巻き込んでしまうため。BAN 逃れは「BAN された後に作り直す」ので、
 * 新しいアカウントに絞っても目的は果たせる。
 */
import { and, eq, gt, isNull, lt, notInArray, or, sql } from "drizzle-orm";
import { insertAdminLog } from "../admin/lib";
import type { Db } from "../db/client";
import { banSignals, users, userTraces } from "../db/schema";
import type { UserRow } from "../types";
import { newId } from "./id";
import type { Trace } from "./trace";

export type SignalKind = (typeof banSignals.$inferSelect)["kind"];

/** 自動 BAN を記録するときの「操作した人」 */
export const SYSTEM_ACTOR = "system";

/** 種類ごとの既定の有効期限(null は無期限) */
export const SIGNAL_TTL_MS: Record<SignalKind, number | null> = {
  device: null,
  fp: 180 * 24 * 60 * 60 * 1000, // 180日(ブラウザの更新で指紋は変わっていく)
  ip: 7 * 24 * 60 * 60 * 1000, // 7日(IP は別の人に割り当て直される)
  ip_net: 7 * 24 * 60 * 60 * 1000,
};

/** 痕跡のうち、目印と照らし合わせる値 */
function traceValues(trace: Pick<Trace, "deviceId" | "ipHash" | "fpHash" | "ipNetHash">) {
  return {
    device: trace.deviceId,
    ip: trace.ipHash,
    fp: trace.fpHash,
    ip_net: trace.ipNetHash,
  } satisfies Record<SignalKind, string | null>;
}

/**
 * 痕跡を保存する(同じ環境なら hits を増やすだけ)SQL を作る。
 * 実行はしないので、ほかのクエリと同じ batch に入れられる。
 */
export function upsertTrace(db: Db, userId: string, trace: Trace, now: Date) {
  const { traceKey, client, ...rest } = trace;
  return db
    .insert(userTraces)
    .values({
      id: newId(),
      userId,
      traceKey,
      ...rest,
      client,
      firstSeenAt: now,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: [userTraces.userId, userTraces.traceKey],
      set: { lastSeenAt: now, hits: sql`${userTraces.hits} + 1` },
    });
}

/** 痕跡に一致する、有効な目印を探す SQL を作る(自分自身の BAN から作られたものは除く) */
export function findMatchingSignals(db: Db, userId: string, trace: Trace, now: Date) {
  const values = traceValues(trace);
  const conditions = (Object.entries(values) as [SignalKind, string | null][])
    .filter(([, v]) => v !== null)
    .map(([kind, v]) => and(eq(banSignals.kind, kind), eq(banSignals.value, v as string)));

  return db
    .select({
      kind: banSignals.kind,
      createdAt: banSignals.createdAt,
      sourceName: users.name,
    })
    .from(banSignals)
    .innerJoin(users, eq(banSignals.sourceUserId, users.id))
    .where(
      and(
        or(...conditions),
        or(isNull(banSignals.expiresAt), gt(banSignals.expiresAt, now)),
        // 自分の BAN から作った目印に自分が一致するのは当然なので除く
        sql`${banSignals.sourceUserId} <> ${userId}`,
      ),
    );
}

type MatchedSignal = Awaited<ReturnType<typeof findMatchingSignals>>[number];

/**
 * 一致した目印から、どう扱うかを決める。
 *   ban     : 自動で BAN する
 *   suspect : 要確認の印を付ける
 * 何も一致しなければ null。
 */
export function decide(
  user: Pick<UserRow, "createdAt">,
  matched: MatchedSignal[],
): { action: "ban" | "suspect"; reason: string } | null {
  const isBan = (s: MatchedSignal) =>
    s.kind === "device" || (s.kind === "ip" && user.createdAt.getTime() >= s.createdAt.getTime());

  const ban = matched.find(isBan);
  if (ban) return { action: "ban", reason: `auto_ban:${ban.kind}:${ban.sourceName}` };

  // 要確認の理由は、強い順(ip → fp → ip_net)に1つだけ書く
  const order: SignalKind[] = ["ip", "fp", "ip_net"];
  const suspect = order
    .map((kind) => matched.find((s) => s.kind === kind))
    .find((s) => s !== undefined);
  if (suspect)
    return { action: "suspect", reason: `suspect:${suspect.kind}:${suspect.sourceName}` };
  return null;
}

/**
 * 判定の結果をユーザーに反映する。BAN したら、変更後のユーザーを返す。
 * すでに BAN されている人・すでに印が付いている人には、印を重ねない。
 */
export async function applyDecision(
  db: Db,
  user: UserRow,
  decision: ReturnType<typeof decide>,
): Promise<UserRow> {
  if (!decision || user.status === "banned") return user;

  if (decision.action === "ban") {
    await db.batch([
      db
        .update(users)
        .set({ status: "banned", flagReason: decision.reason })
        .where(eq(users.id, user.id)),
      insertAdminLog(db, SYSTEM_ACTOR, "auto_ban", user.id),
    ]);
    return { ...user, status: "banned", flagReason: decision.reason };
  }

  if (user.flagReason) return user;
  await db.update(users).set({ flagReason: decision.reason }).where(eq(users.id, user.id));
  return { ...user, flagReason: decision.reason };
}

/**
 * BAN したユーザーの痕跡から目印を作る SQL(管理画面から呼ぶ)。
 * kinds で選んだ種類だけを作る。同じ目印がすでにあれば何もしない。
 */
export async function buildSignalInserts(
  db: Db,
  userId: string,
  kinds: SignalKind[],
  createdBy: string,
  now: Date,
) {
  if (kinds.length === 0) return [];
  const traces = await db
    .select({
      deviceId: userTraces.deviceId,
      ipHash: userTraces.ipHash,
      fpHash: userTraces.fpHash,
      ipNetHash: userTraces.ipNetHash,
    })
    .from(userTraces)
    .where(eq(userTraces.userId, userId));

  const rows = new Map<string, typeof banSignals.$inferInsert>();
  for (const trace of traces) {
    const values = traceValues(trace);
    for (const kind of kinds) {
      const value = values[kind];
      if (!value) continue;
      const ttl = SIGNAL_TTL_MS[kind];
      rows.set(`${kind}:${value}`, {
        id: newId(),
        kind,
        value,
        sourceUserId: userId,
        createdBy,
        createdAt: now,
        expiresAt: ttl === null ? null : new Date(now.getTime() + ttl),
      });
    }
  }
  if (rows.size === 0) return [];
  return [
    db
      .insert(banSignals)
      .values([...rows.values()])
      .onConflictDoNothing(),
  ];
}

/** BAN を解除したら、そのユーザーから作った目印も消す */
export function deleteSignalsFrom(db: Db, userId: string) {
  return db.delete(banSignals).where(eq(banSignals.sourceUserId, userId));
}

/**
 * 期限切れの目印と、古い痕跡を消す SQL(Cron で1日1回実行する)。
 * 痕跡は個人に結びつく情報なので、必要以上に持ち続けない。
 * ただし BAN 中のユーザーの痕跡は、関連アカウントを調べるために残す。
 */
export function cleanupStatements(db: Db, now: Date, traceRetentionMs: number) {
  const bannedIds = db.select({ id: users.id }).from(users).where(eq(users.status, "banned"));
  return [
    db.delete(banSignals).where(lt(banSignals.expiresAt, now)),
    db
      .delete(userTraces)
      .where(
        and(
          lt(userTraces.lastSeenAt, new Date(now.getTime() - traceRetentionMs)),
          notInArray(userTraces.userId, bannedIds),
        ),
      ),
  ] as const;
}
