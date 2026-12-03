/**
 * requireAdmin: Cloudflare Access が付けた JWT を検証し、管理者を特定する。
 *
 * Access は、ログインした人のリクエストにだけ `Cf-Access-Jwt-Assertion` ヘッダーで
 * 署名付きの JWT を付けて Worker に渡す。Worker 側では次を確かめる:
 *   - 署名: Access の公開鍵(JWKS)で検証する → 偽造されていない
 *   - iss: 自分のチームドメインが発行した
 *   - aud: この Worker 用の Access アプリケーション向けに発行された
 *   - exp / nbf: 有効期限内
 *
 * 「Access で守っているから Worker 側の検証は要らない」とは考えない。
 * 設定ミスで Access が外れたり、別の経路から Worker に届いたりしたときの最後の砦になる。
 *
 * 設定が足りないときは、通すのではなく 503 で止める(fail closed)。
 */
import { createMiddleware } from "hono/factory";
import { verifyWithJwks } from "hono/jwt";
import type { AdminEnv } from "./types";

type Jwk = Parameters<typeof verifyWithJwks>[1]["keys"] extends (infer K)[] | undefined ? K : never;

/**
 * 公開鍵(JWKS)のキャッシュ。
 * リクエストごとに取りに行くと遅く、外部への通信も増えるので、5分間メモリに置く。
 * Worker のグローバル変数は、同じインスタンス(isolate)が処理する間はリクエストをまたいで残る。
 * 「消えても困らない、誰にとっても同じ値」なのでキャッシュに使ってよい
 * (ユーザーごとのデータをグローバルに置くのは厳禁)。
 */
let jwksCache: { url: string; keys: Jwk[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 5 * 60 * 1000;

async function getJwks(url: string, forceRefresh = false): Promise<Jwk[]> {
  const fresh =
    jwksCache && jwksCache.url === url && Date.now() - jwksCache.fetchedAt < JWKS_TTL_MS;
  if (jwksCache && fresh && !forceRefresh) return jwksCache.keys;

  const res = await fetch(url);
  if (!res.ok) throw new Error(`failed to fetch JWKS: HTTP ${res.status}`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  jwksCache = { url, keys, fetchedAt: Date.now() };
  return keys;
}

/** テスト用: キャッシュを空にする */
export function clearJwksCache() {
  jwksCache = null;
}

function isLocalhost(url: string): boolean {
  const { hostname } = new URL(url);
  return hostname === "localhost" || hostname === "127.0.0.1";
}

export const requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
  const { ACCESS_TEAM_DOMAIN, ACCESS_AUD, ADMIN_DEV_EMAIL } = c.env;

  // ローカル開発: Access がないので、.dev.vars の ADMIN_DEV_EMAIL で代用する
  if (ADMIN_DEV_EMAIL && isLocalhost(c.req.url)) {
    c.set("adminEmail", ADMIN_DEV_EMAIL);
    return next();
  }

  if (!ACCESS_TEAM_DOMAIN || !ACCESS_AUD) {
    console.error("Access is not configured: set ACCESS_TEAM_DOMAIN and ACCESS_AUD");
    return c.json({ error: "admin_not_configured" as const }, 503);
  }

  const token = c.req.header("Cf-Access-Jwt-Assertion");
  if (!token) return c.json({ error: "unauthorized" as const }, 401);

  const certsUrl = `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`;
  const verify = async (keys: Jwk[]) =>
    verifyWithJwks(token, {
      keys,
      allowedAlgorithms: ["RS256"],
      verification: { iss: ACCESS_TEAM_DOMAIN, aud: ACCESS_AUD },
    });

  let payload: Awaited<ReturnType<typeof verifyWithJwks>>;
  try {
    try {
      payload = await verify(await getJwks(certsUrl));
    } catch {
      // 鍵は約6週間ごとに入れ替わる。キャッシュが古い可能性があるので、取り直して1回だけ再挑戦する
      payload = await verify(await getJwks(certsUrl, true));
    }
  } catch (err) {
    console.warn("invalid Access JWT", err);
    return c.json({ error: "forbidden" as const }, 403);
  }

  if (typeof payload.email !== "string") return c.json({ error: "forbidden" as const }, 403);
  c.set("adminEmail", payload.email);
  await next();
});
