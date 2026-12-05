/**
 * レート制限(フェーズ7)。Workers Rate Limiting バインディングを使う。
 *
 *   env.RL_POST.limit({ key: "u:ユーザーID" }) → { success: true | false }
 *
 * - 数は Cloudflare の拠点ごとに数えられ、おおよその値(厳密な上限ではない)。
 *   スパムの勢いを落とすのが目的なので、それで十分。厳密さが必要なら Durable Objects を使う。
 * - キーは「誰の回数か」。公式ドキュメントは IP をキーにするのを勧めていない(大勢で共有されるため)。
 *   ログイン後の操作はユーザー ID、ユーザーがまだいない作成時だけ IP を使う。
 *   IPv6 はアドレスではなく /64 単位で数える(lib/trace.ts の rateLimitIpKey)。
 */
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { rateLimitIpKey } from "../lib/trace";
import type { AppEnv } from "../types";

type LimiterName = "RL_SIGNUP" | "RL_POST" | "RL_COMMENT" | "RL_REACTION";

export function rateLimit(name: LimiterName, key: (c: Context<AppEnv>) => string) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const { success } = await c.env[name].limit({ key: key(c) });
    if (!success) {
      // Retry-After: 何秒後にやり直せばよいかをブラウザ(や行儀のよいボット)に伝える
      c.header("Retry-After", "60");
      return c.json({ error: "rate_limited" as const }, 429);
    }
    await next();
  });
}

/** ログイン中のユーザーをキーにする(requireUser の後で使う) */
export function userKey(c: Context<AppEnv>): string {
  return `u:${c.get("user")?.id}`;
}

/**
 * 接続元(Cloudflare が付ける CF-Connecting-IP)をレート制限のキーにする形。
 * IPv6 は /64 にまとめる。末尾だけ変えた大量のアドレスから送られても、同じ接続元として数える
 */
export function clientIp(c: Context): string {
  return rateLimitIpKey(c.req.header("cf-connecting-ip") ?? "0.0.0.0");
}
