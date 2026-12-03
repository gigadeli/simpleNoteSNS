/**
 * セッショントークンの生成とハッシュ化。
 *
 * - トークン: 32バイト(256bit)の暗号学的乱数。推測は事実上不可能
 * - DB には SHA-256 ハッシュだけを保存する
 *   → DB の中身が漏れても、そこから Cookie の値を作ることはできない
 *   (パスワードと違いトークン自体が十分ランダムなので、bcrypt のような遅いハッシュは不要)
 *
 * Workers には Web Crypto API(crypto.getRandomValues / crypto.subtle)が標準で入っている。
 */

/** バイト列を base64url(URL や Cookie にそのまま入れられる base64)にする */
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function generateToken(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
