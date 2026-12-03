/**
 * テスト用のヘルパー。
 * app.request() は「本物のサーバーを立てずに Hono アプリへリクエストを送る」関数。
 * 第3引数に env(D1 などのバインディング)、第4引数に ExecutionContext を渡す。
 */
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { app } from "../src/index";

export async function request(path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  // ブラウザが同じオリジンのページから送るときと同じく Origin を付ける(CSRF 対策を通すため)
  const headers = new Headers(init.headers);
  if (!headers.has("origin")) headers.set("origin", "http://localhost");
  const res = await app.request(`http://localhost${path}`, { ...init, headers }, env, ctx);
  // waitUntil で登録された裏の処理(last_seen_at の更新など)が終わるまで待つ
  await waitOnExecutionContext(ctx);
  return res;
}

/** Set-Cookie ヘッダーから「名前=値」の部分だけを取り出す(次のリクエストの Cookie に使う) */
export function cookieFrom(res: Response): string {
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Set-Cookie header is missing");
  return setCookie.split(";")[0]!;
}

/** テストごとに違う IP にする(ユーザー作成のレート制限は IP 単位なので) */
export function randomIp(): string {
  const n = crypto.getRandomValues(new Uint8Array(3));
  return `10.${n[0]}.${n[1]}.${n[2]}`;
}

/** Turnstile を通った体のヘッダー(siteverify はテストではモック。fetch-mock.ts) */
export const TURNSTILE = { "X-Turnstile-Token": "test-token" };

/** 新しいユーザーを作り、その Cookie を返す。headers で IP や端末 ID を指定できる */
export async function signUp(
  headers: Record<string, string> = {},
): Promise<{ cookie: string; user: { id: string; name: string } }> {
  const res = await request("/api/session", {
    method: "POST",
    headers: { "cf-connecting-ip": randomIp(), ...TURNSTILE, ...headers },
  });
  if (res.status !== 201) throw new Error(`signUp failed: HTTP ${res.status}`);
  const { user } = await res.json<{ user: { id: string; name: string } }>();
  return { cookie: cookieFrom(res), user };
}

/** JSON を POST する */
export function postJson(path: string, body: unknown, cookie?: string) {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
}

/** multipart/form-data で投稿する(ブラウザの FormData と同じ形) */
export function postForm(
  cookie: string,
  fields: { body?: string; images?: { bytes: Uint8Array; type?: string; dims?: string }[] },
  headers: Record<string, string> = {},
) {
  const form = new FormData();
  if (fields.body !== undefined) form.append("body", fields.body);
  for (const img of fields.images ?? []) {
    form.append("images[]", new File([img.bytes], "image", { type: img.type ?? "image/webp" }));
    form.append("dims[]", img.dims ?? "100x50");
  }
  return request("/api/posts", {
    method: "POST",
    headers: { cookie, ...TURNSTILE, ...headers },
    body: form,
  });
}

/** 先頭がマジックバイトになっている、テスト用の偽の画像データ */
export const fakeImage = {
  webp: (size = 64) => {
    const b = new Uint8Array(size);
    b.set(new TextEncoder().encode("RIFF"), 0);
    b.set(new TextEncoder().encode("WEBP"), 8);
    return b;
  },
  jpeg: (size = 64) => {
    const b = new Uint8Array(size);
    b.set([0xff, 0xd8, 0xff, 0xe0], 0);
    return b;
  },
  png: () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
};
