/**
 * テスト中の外部への fetch を差し替える。
 *
 * Worker は Turnstile の siteverify や、Access の公開鍵(JWKS)を fetch で取りに行く。
 * テストでは本物のサーバーに繋がず、URL ごとに登録した関数で応答を作る。
 *   fetchRoutes.set(url, (req) => Response.json(...))
 * 登録のない URL に fetch したら、テストを失敗させる(気づかないうちに外へ出ないように)。
 */
import { vi } from "vitest";

export const TURNSTILE_SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** このトークンを送ると、siteverify が「失敗」を返す */
export const FAILING_TURNSTILE_TOKEN = "fail";

export const fetchRoutes = new Map<string, (req: Request) => Response | Promise<Response>>();

function defaultRoutes() {
  fetchRoutes.clear();
  // Turnstile の siteverify。テスト用キーと同じく、hostname は example.com を返す
  fetchRoutes.set(TURNSTILE_SITEVERIFY, async (req) => {
    const { response } = await req.json<{ response: string }>();
    return response === FAILING_TURNSTILE_TOKEN
      ? Response.json({ success: false, "error-codes": ["invalid-input-response"] })
      : Response.json({ success: true, hostname: "example.com" });
  });
}

export function installFetchMock() {
  defaultRoutes();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const req = new Request(input, init);
    const handler = fetchRoutes.get(req.url);
    if (!handler) throw new Error(`unexpected fetch: ${req.url}`);
    return handler(req);
  });
}
