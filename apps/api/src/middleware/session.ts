/**
 * session ミドルウェア: Cookie からログイン中のユーザーを特定し、c.set("user", ...) する。
 *
 * 流れ:
 *   Cookie(__Host-sid)のトークン
 *     → SHA-256 でハッシュ化
 *     → sessions と users を JOIN して検索(期限切れは除外)
 *     → 見つかれば c.set("user", user)、なければ null
 *
 * ここではエラーにしない(未ログインでも見られる API があるため)。
 * ログイン必須の API には、後ろに requireUser を付ける。
 */
import { and, eq, gt } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { sessions, users } from "../db/schema";
import { readSessionCookie } from "../lib/session-cookie";
import { hashToken } from "../lib/token";
import type { AppEnv, UserRow } from "../types";

/** last_seen_at を更新する間隔。毎リクエスト書き込むと D1 の書き込み枠を消費するので間引く */
const LAST_SEEN_INTERVAL_MS = 60 * 60 * 1000; // 1時間

export const session = createMiddleware<AppEnv>(async (c, next) => {
  c.set("user", null);

  const token = readSessionCookie(c);
  if (token) {
    const db = c.get("db");
    const now = new Date();
    const row = await db
      .select({ user: users })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, await hashToken(token)), gt(sessions.expiresAt, now)))
      .get();

    if (row) {
      c.set("user", row.user);

      if (now.getTime() - row.user.lastSeenAt.getTime() > LAST_SEEN_INTERVAL_MS) {
        // waitUntil: レスポンスを返した後に処理を続けてよい、と Workers に伝える。
        // 利用者を待たせずに、裏で書き込みだけ済ませられる
        c.executionCtx.waitUntil(
          db.update(users).set({ lastSeenAt: now }).where(eq(users.id, row.user.id)).run(),
        );
      }
    }
  }

  await next();
});

/**
 * requireUser: ログインしていなければ 401 を返す。
 *
 * 型の工夫: このミドルウェアは Variables の user を `UserRow`(null なし)として宣言している。
 * Hono はルートに付けたミドルウェアの型を、アプリ全体の型と「交差型(&)」で合成する。
 *   (UserRow | null) & UserRow  →  UserRow
 * そのため requireUser を付けたハンドラでは、c.get("user") が null にならない型になる。
 */
export const requireUser = createMiddleware<{
  Bindings: AppEnv["Bindings"];
  Variables: { user: UserRow };
}>(async (c, next) => {
  if (!c.get("user")) {
    return c.json({ error: "unauthorized" }, 401);
  }
  await next();
});

/**
 * requireActiveUser: requireUser に加えて、BAN されたユーザーを 403 で弾く。
 * 書き込み系(投稿・コメント・リアクション)の API に付ける。
 */
export const requireActiveUser = createMiddleware<{
  Bindings: AppEnv["Bindings"];
  Variables: { user: UserRow };
}>(async (c, next) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  if (user.status === "banned") return c.json({ error: "banned" }, 403);
  await next();
});
