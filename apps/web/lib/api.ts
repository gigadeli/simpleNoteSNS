/**
 * 型付き API クライアント(Hono RPC)。
 *
 * `AppType` は API 側(apps/api/src/index.ts)で export した「ルートの型」。
 * `import type` なので、API のコードはフロントのバンドルに入らない(型だけ使う)。
 *
 *   api.api.health.$get() → 戻り値の型が自動で付く。パスを打ち間違えると型エラーになる
 */
import type { AppType } from "@app/api";
import { CLIENT_INFO_HEADER, DEVICE_ID_HEADER } from "@app/shared";
import { hc } from "hono/client";
import { clientInfoHeader, getDeviceId } from "./client-info";

// 同じオリジンの /api を呼ぶので、ベース URL はページと同じ場所にする。
// headers に関数を渡すと、リクエストのたびに呼ばれる(フェーズ7: 端末 ID と環境情報を付ける)
export const api = hc<AppType>("/", {
  headers: async (): Promise<Record<string, string>> => {
    if (typeof window === "undefined") return {};
    const headers: Record<string, string> = {};
    const deviceId = getDeviceId();
    if (deviceId) headers[DEVICE_ID_HEADER] = deviceId;
    const info = await clientInfoHeader();
    if (info) headers[CLIENT_INFO_HEADER] = info;
    return headers;
  },
});
