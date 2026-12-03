/**
 * セッション Cookie の名前と属性を1か所にまとめる。
 *
 * 名前の `__Host-` 接頭辞: ブラウザが次の条件を満たす Cookie しか受け付けなくなる
 *   - Secure(HTTPS のみ。ただし localhost は例外的に http でも可)
 *   - Path=/
 *   - Domain 属性なし(サブドメインから上書きされない)
 * → 「別のサブドメインから偽の Cookie を差し込む」攻撃を防げる
 */
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

export const SESSION_COOKIE = "sid";
/** セッションの有効期間(1年) */
export const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

export function readSessionCookie(c: Context): string | undefined {
  // prefix: "host" を付けると、自動で "__Host-sid" という名前で読む
  return getCookie(c, SESSION_COOKIE, "host");
}

export function writeSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    prefix: "host", // → __Host-sid。secure: true と path: "/" が自動で付く
    httpOnly: true, // JavaScript(document.cookie)から読めない → XSS で盗まれない
    sameSite: "Lax", // 他サイトからの POST には Cookie が付かない → CSRF 対策
    maxAge: SESSION_TTL_MS / 1000, // 秒で指定
  });
}

export function clearSessionCookie(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { prefix: "host" });
}
