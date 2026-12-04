/**
 * テスト中の外部への fetch を差し替える。
 *
 * Worker は Access の公開鍵(JWKS)などを fetch で取りに行く。
 * テストでは本物のサーバーに繋がず、URL ごとに登録した関数で応答を作る。
 *   fetchRoutes.set(url, (req) => Response.json(...))
 * 登録のない URL に fetch したら、テストを失敗させる(気づかないうちに外へ出ないように)。
 */
import { vi } from "vitest";

export const fetchRoutes = new Map<string, (req: Request) => Response | Promise<Response>>();

function defaultRoutes() {
  fetchRoutes.clear();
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
