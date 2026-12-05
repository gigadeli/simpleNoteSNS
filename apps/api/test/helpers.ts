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

/** 新しいユーザーを作り、その Cookie を返す。headers で IP や端末 ID を指定できる */
export async function signUp(
  headers: Record<string, string> = {},
): Promise<{ cookie: string; user: { id: string; name: string } }> {
  const res = await request("/api/session", {
    method: "POST",
    headers: { "cf-connecting-ip": randomIp(), ...headers },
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
  fields: { body?: string; images?: { bytes: Uint8Array; type?: string }[] },
  headers: Record<string, string> = {},
) {
  const form = new FormData();
  if (fields.body !== undefined) form.append("body", fields.body);
  for (const img of fields.images ?? []) {
    form.append("images[]", new File([img.bytes], "image", { type: img.type ?? "image/webp" }));
  }
  return request("/api/posts", {
    method: "POST",
    headers: { cookie, ...headers },
    body: form,
  });
}

/**
 * テスト用の偽の画像データ。先頭のマジックバイトと、幅・高さを書いたヘッダーだけが本物の形で、
 * 画素のデータはない(サーバーはヘッダーしか読まないので、これで足りる)。
 *   webp: 拡張形式(VP8X)のチャンク。24バイト目から「幅-1」「高さ-1」を 3バイトずつ
 *   jpeg: APP0 の後ろに SOF0。高さ・幅を 2バイトずつ(ビッグエンディアン)
 */
export const fakeImage = {
  webp: (size = 64, width = 100, height = 50) => {
    const b = new Uint8Array(size);
    b.set(new TextEncoder().encode("RIFF"), 0);
    b.set(new TextEncoder().encode("WEBPVP8X"), 8);
    const w = width - 1;
    const h = height - 1;
    b.set(
      [w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff, h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff],
      24,
    );
    return b;
  },
  jpeg: (size = 64, width = 100, height = 50) => {
    const b = new Uint8Array(size);
    // FF D8(始まり) / FF E0 長さ 4(APP0。中身2バイト) / FF C0 長さ 11(SOF0)
    b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00], 0);
    b.set([0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff], 8);
    return b;
  },
  png: () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
};
