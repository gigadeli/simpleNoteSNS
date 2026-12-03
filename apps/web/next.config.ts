/**
 * Next.js の設定。
 *
 * 本番: `output: "export"` で静的ファイル(out/)を書き出し、Hono の Worker が配信する。
 *       SSR は使わない(理由は docs/design.md 3章)。
 * 開発: `next dev`(:3000)から /api/* を wrangler dev(:8787)へ転送する。
 *       こうするとブラウザからは同じオリジンに見えるので、本番と同じ条件で Cookie を試せる。
 */
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  // shared パッケージは TypeScript のまま参照しているので、Next.js にトランスパイルさせる
  transpilePackages: ["@app/shared"],
  ...(isDev
    ? {
        // 開発サーバーは、localhost 以外のホストからの開発用リソース(HMR など)を既定で拒否する。
        // 127.0.0.1 でも開けるように許可する(localhost とは Cookie が別になるので、
        // 「Cookie がない初回アクセス」を試すときに便利)
        allowedDevOrigins: ["127.0.0.1"],
        async rewrites() {
          return [
            // 管理 API は管理者用 Worker(:8788)へ。上から順に評価されるので、/api/:path* より先に書く
            { source: "/api/admin/:path*", destination: "http://localhost:8788/api/admin/:path*" },
            { source: "/api/:path*", destination: "http://localhost:8787/api/:path*" },
            { source: "/img/:path*", destination: "http://localhost:8787/img/:path*" },
          ];
        },
      }
    : {
        output: "export",
        // static export では Next.js の画像最適化サーバーが使えない
        images: { unoptimized: true },
      }),
};

export default nextConfig;
