/**
 * requireTurnstile: Cloudflare Turnstile のトークンを検証する(フェーズ7)。
 *
 * Turnstile は無料の CAPTCHA。ほとんどの人には何も表示されず、ブラウザの裏で
 * 「人間らしいか」を確かめてトークンを発行する。怪しいときだけチェックボックスが出る。
 *
 *   ブラウザ: ウィジェットを実行 → トークン(5分有効・1回だけ使える)
 *       │ X-Turnstile-Token ヘッダーで送る
 *   Worker : siteverify API にトークンと秘密鍵を送り、本物か確かめる
 *
 * トークンを確かめずに「ブラウザで Turnstile を通った」ことを信じてはいけない
 * (ボットはブラウザを使わずに API を直接呼べるため)。
 */
import { TURNSTILE_HEADER } from "@app/shared";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../types";
import { clientIp } from "./rate-limit";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

type SiteverifyResponse = {
  success: boolean;
  "error-codes"?: string[];
  hostname?: string;
  action?: string;
};

/** 公式のテスト用シークレットキー(1x0000…AA など)。hostname が example.com で返ってくる */
function isTestSecret(secret: string): boolean {
  return /^[123]x0{31}AA$/.test(secret);
}

/** action: ウィジェット側で指定した操作名。別の操作用に取ったトークンの使い回しを防ぐ */
export function requireTurnstile(action: "signup" | "post") {
  return createMiddleware<AppEnv>(async (c, next) => {
    const secret = c.env.TURNSTILE_SECRET_KEY;
    if (!secret) {
      // 設定がないときは通さない(fail closed)
      console.error("TURNSTILE_SECRET_KEY is not set");
      return c.json({ error: "turnstile_not_configured" as const }, 503);
    }

    const token = c.req.header(TURNSTILE_HEADER);
    if (!token || token.length > 2048) {
      return c.json({ error: "turnstile_required" as const }, 400);
    }

    let result: SiteverifyResponse;
    try {
      const res = await fetch(SITEVERIFY_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          secret,
          response: token,
          remoteip: clientIp(c),
          // 通信エラーでやり直したとき、同じ検証として扱ってもらうための ID
          idempotency_key: crypto.randomUUID(),
        }),
      });
      // siteverify は、シークレットキーが不正なときなどは 200 以外のステータスで
      // { success: false, "error-codes": [...] } を返す。JSON が読めればそれで判定する
      // (読めないときだけ「Turnstile が使えない」として 503 にする)
      result = await res.json<SiteverifyResponse>();
    } catch (err) {
      console.error("turnstile siteverify failed", err);
      return c.json({ error: "turnstile_unavailable" as const }, 503);
    }

    if (!result.success) {
      console.warn("turnstile rejected", result["error-codes"]);
      return c.json({ error: "turnstile_failed" as const }, 403);
    }
    // 本番のキーでは、どの操作・どのサイトのために発行されたトークンかも確かめる
    // (テスト用のキーは action を返さず、hostname は常に example.com)
    if (!isTestSecret(secret)) {
      const host = new URL(c.req.url).hostname;
      if (result.action !== action || result.hostname !== host) {
        console.warn("turnstile mismatch", { action: result.action, hostname: result.hostname });
        return c.json({ error: "turnstile_failed" as const }, 403);
      }
    }
    await next();
  });
}
