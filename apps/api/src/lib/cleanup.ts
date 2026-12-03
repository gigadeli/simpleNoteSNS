/**
 * 定期実行(Cron Triggers)の処理(フェーズ7)。
 * wrangler.jsonc の triggers.crons で決めた時刻に、Worker の scheduled() が呼ばれる。
 */
import { createDb } from "../db/client";
import type { Bindings } from "../types";
import { cleanupStatements } from "./ban-signals";

/** 痕跡を残しておく期間。これより古いものは消す(BAN 中のユーザーの分は残す) */
export const TRACE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

/** 古い痕跡と、期限切れの BAN の目印を消す */
export async function scheduled(_controller: ScheduledController, env: Bindings) {
  const db = createDb(env.DB);
  const [signals, traces] = await db.batch(cleanupStatements(db, new Date(), TRACE_RETENTION_MS));
  console.log(`cleanup: ${signals.meta.changes} signals, ${traces.meta.changes} traces deleted`);
}
