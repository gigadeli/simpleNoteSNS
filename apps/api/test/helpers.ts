/**
 * テスト用のヘルパー。
 * app.request() は「本物のサーバーを立てずに Hono アプリへリクエストを送る」関数。
 * 第3引数に env(D1 などのバインディング)、第4引数に ExecutionContext を渡す。
 */
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import app from "../src/index";

export async function request(path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  const res = await app.request(`http://localhost${path}`, init, env, ctx);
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

/** 新しいユーザーを作り、その Cookie を返す */
export async function signUp(): Promise<{ cookie: string; user: { id: string; name: string } }> {
  const res = await request("/api/session", { method: "POST" });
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
