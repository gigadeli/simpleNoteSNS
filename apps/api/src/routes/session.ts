/**
 * POST /api/session — セッションを用意する(なければユーザーを自動作成)
 *
 * - すでに有効な Cookie があれば、そのユーザーを返すだけ(何度呼んでも同じ結果 = 冪等)
 * - なければ、ユーザーとセッションを作って Cookie を発行する
 *
 * 新しく作るときだけ(フェーズ7):
 *   - IP 単位のレート制限(同じ IP から 1分に5人まで)
 *   - Turnstile でボットを弾く
 *   - 痕跡を記録し、BAN の目印と照合する(BAN された人の作り直しなら、作った直後に BAN する)
 */
import type { SessionResponse } from "@app/shared";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { MiddlewareHandler } from "hono/types";
import { sessions, users } from "../db/schema";
import { applyDecision, decide, findMatchingSignals, upsertTrace } from "../lib/ban-signals";
import { isUniqueViolation } from "../lib/db-errors";
import { newId } from "../lib/id";
import { generateUserName } from "../lib/names";
import { toPublicUser } from "../lib/public-user";
import { SESSION_TTL_MS, writeSessionCookie } from "../lib/session-cookie";
import { generateToken, hashToken } from "../lib/token";
import { collectTrace } from "../lib/trace";
import { clientIp, rateLimit } from "../middleware/rate-limit";
import { requireTurnstile } from "../middleware/turnstile";
import type { AppEnv, UserRow } from "../types";

/** 名前が重複したときに作り直す回数の上限 */
const MAX_NAME_ATTEMPTS = 5;

/** ログイン済みなら素通りし、まだならミドルウェアを実行する */
function onlyAnonymous(mw: MiddlewareHandler<AppEnv>) {
  return createMiddleware<AppEnv>((c, next) => (c.get("user") ? next() : mw(c, next)));
}

export const sessionRoute = new Hono<AppEnv>().post(
  "/",
  onlyAnonymous(rateLimit("RL_SIGNUP", (c) => `ip:${clientIp(c)}`)),
  onlyAnonymous(requireTurnstile("signup")),
  async (c) => {
    const current = c.get("user");
    if (current) {
      return c.json({ user: toPublicUser(current), created: false } satisfies SessionResponse, 200);
    }

    const secret = c.env.TRACE_SECRET;
    if (!secret) throw new Error("TRACE_SECRET is not set");
    const trace = await collectTrace(c, secret);

    const db = c.get("db");
    const token = generateToken();
    const tokenHash = await hashToken(token);

    for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
      const now = new Date();
      const user: UserRow = {
        id: newId(),
        name: generateUserName(),
        status: "active",
        createdAt: now,
        lastSeenAt: now,
        flagReason: null,
      };

      let matched: Awaited<ReturnType<typeof findMatchingSignals>>;
      try {
        // batch: 複数のクエリを1回の通信で送り、トランザクションとして実行する。
        // 途中で失敗したら全部取り消される(ユーザーだけ作られてセッションがない、が起きない)
        [, , , matched] = await db.batch([
          db.insert(users).values(user),
          db.insert(sessions).values({
            tokenHash,
            userId: user.id,
            createdAt: now,
            expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
          }),
          upsertTrace(db, user.id, trace, now),
          findMatchingSignals(db, user.id, trace, now),
        ]);
      } catch (err) {
        if (isUniqueViolation(err, "users.name")) {
          console.warn(`user name collision: ${user.name} (attempt ${attempt})`);
          continue; // 名前がかぶった → 別の名前でやり直す
        }
        throw err;
      }

      // BAN された人の作り直しなら、ここで BAN される。
      // セッションはそのまま発行する(閲覧はできる。書き込もうとすると 403 "banned")
      await applyDecision(db, user, decide(user, matched));

      writeSessionCookie(c, token);
      return c.json({ user: toPublicUser(user), created: true } satisfies SessionResponse, 201);
    }

    throw new Error(`could not generate a unique user name in ${MAX_NAME_ATTEMPTS} attempts`);
  },
);
