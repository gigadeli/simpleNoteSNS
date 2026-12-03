/**
 * POST /api/session — セッションを用意する(なければユーザーを自動作成)
 *
 * - すでに有効な Cookie があれば、そのユーザーを返すだけ(何度呼んでも同じ結果 = 冪等)
 * - なければ、ユーザーとセッションを作って Cookie を発行する
 *
 * TODO(フェーズ7): Turnstile でボットを弾く、IP 単位のレート制限
 */
import type { SessionResponse } from "@app/shared";
import { Hono } from "hono";
import { sessions, users } from "../db/schema";
import { isUniqueViolation } from "../lib/db-errors";
import { newId } from "../lib/id";
import { generateUserName } from "../lib/names";
import { toPublicUser } from "../lib/public-user";
import { SESSION_TTL_MS, writeSessionCookie } from "../lib/session-cookie";
import { generateToken, hashToken } from "../lib/token";
import type { AppEnv } from "../types";

/** 名前が重複したときに作り直す回数の上限 */
const MAX_NAME_ATTEMPTS = 5;

export const sessionRoute = new Hono<AppEnv>().post("/", async (c) => {
  const current = c.get("user");
  if (current) {
    return c.json({ user: toPublicUser(current), created: false } satisfies SessionResponse, 200);
  }

  const db = c.get("db");
  const token = generateToken();
  const tokenHash = await hashToken(token);

  for (let attempt = 1; attempt <= MAX_NAME_ATTEMPTS; attempt++) {
    const now = new Date();
    const user = {
      id: newId(),
      name: generateUserName(),
      status: "active" as const,
      createdAt: now,
      lastSeenAt: now,
    };

    try {
      // batch: 複数のクエリを1回の通信で送り、トランザクションとして実行する。
      // 途中で失敗したら全部取り消される(ユーザーだけ作られてセッションがない、が起きない)
      await db.batch([
        db.insert(users).values(user),
        db.insert(sessions).values({
          tokenHash,
          userId: user.id,
          createdAt: now,
          expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
        }),
      ]);
    } catch (err) {
      if (isUniqueViolation(err, "users.name")) {
        console.warn(`user name collision: ${user.name} (attempt ${attempt})`);
        continue; // 名前がかぶった → 別の名前でやり直す
      }
      throw err;
    }

    writeSessionCookie(c, token);
    return c.json({ user: toPublicUser(user), created: true } satisfies SessionResponse, 201);
  }

  throw new Error(`could not generate a unique user name in ${MAX_NAME_ATTEMPTS} attempts`);
});
