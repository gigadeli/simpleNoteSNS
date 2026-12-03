/**
 * traceUser: 書き込みのたびに、利用者の痕跡を記録し、BAN の目印と照合する(フェーズ7)。
 *
 *   1. 痕跡を集める(IP・端末 ID・ブラウザ環境) … lib/trace.ts
 *   2. 1回の batch で「痕跡を保存」と「一致する目印を探す」を実行する
 *   3. 一致したら自動 BAN / 要確認の印 … lib/ban-signals.ts
 *   4. c.set("user") を更新する → 後ろの requireActiveUser が BAN を弾く
 *
 * requireUser の後、requireActiveUser の前に置く。
 */
import { createMiddleware } from "hono/factory";
import type { Db } from "../db/client";
import { applyDecision, decide, findMatchingSignals, upsertTrace } from "../lib/ban-signals";
import { collectTrace } from "../lib/trace";
import type { Bindings, UserRow } from "../types";

export const traceUser = createMiddleware<{
  Bindings: Bindings;
  Variables: { db: Db; user: UserRow };
}>(async (c, next) => {
  const secret = c.env.TRACE_SECRET;
  if (!secret) throw new Error("TRACE_SECRET is not set");

  const db = c.get("db");
  const user = c.get("user");
  const now = new Date();
  const trace = await collectTrace(c, secret);

  const [, matched] = await db.batch([
    upsertTrace(db, user.id, trace, now),
    findMatchingSignals(db, user.id, trace, now),
  ]);
  c.set("user", await applyDecision(db, user, decide(user, matched)));
  await next();
});
