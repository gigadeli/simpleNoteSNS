/**
 * 型付き API クライアント(Hono RPC)。
 *
 * `AppType` は API 側(apps/api/src/index.ts)で export した「ルートの型」。
 * `import type` なので、API のコードはフロントのバンドルに入らない(型だけ使う)。
 *
 *   api.api.health.$get() → 戻り値の型が自動で付く。パスを打ち間違えると型エラーになる
 */
import type { AppType } from "@app/api";
import { hc } from "hono/client";

// 同じオリジンの /api を呼ぶので、ベース URL はページと同じ場所にする
export const api = hc<AppType>("/");
