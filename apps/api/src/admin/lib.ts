import { type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Db } from "../db/client";
import { adminLogs } from "../db/schema";
import { newId } from "../lib/id";

export type AdminAction =
  | "ban_user"
  | "unban_user"
  | "delete_post"
  | "delete_comment"
  /** BAN の目印に一致したため、システムが自動で BAN した(フェーズ7) */
  | "auto_ban"
  | "delete_signal";

/**
 * 管理操作のログを INSERT する文を作る。
 * 実行はせずに返すので、操作本体と同じ db.batch に入れられる
 * (「操作はしたがログが残らない」を防ぐ)。
 */
export function insertAdminLog(db: Db, adminEmail: string, action: AdminAction, targetId: string) {
  return db
    .insert(adminLogs)
    .values({ id: newId(), adminEmail, action, targetId, createdAt: new Date() });
}

/**
 * 部分一致検索(LIKE '%q%')。
 * 入力に % や _ が入っていると LIKE のワイルドカードとして働いてしまうので、
 * \ でエスケープし、ESCAPE '\' で「\ の次の文字はそのままの文字」と SQLite に伝える。
 */
export function containsText(column: SQLiteColumn, q: string): SQL {
  const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  return sql`${column} LIKE ${`%${escaped}%`} ESCAPE '\\'`;
}
