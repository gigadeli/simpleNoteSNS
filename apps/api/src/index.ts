/**
 * Worker のエントリーポイント。
 *
 * リクエストの流れ:
 *   ブラウザ → Cloudflare
 *     ├─ /api/*, /img/*  → この Worker(Hono)
 *     └─ それ以外         → 静的ファイル(Next.js の out/)。Worker は起動しない
 *   (振り分けは wrangler.jsonc の assets.run_worker_first)
 */
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { createDb } from "./db/client";
import { scheduled } from "./lib/cleanup";
import { session } from "./middleware/session";
import { commentsRoute, postCommentsRoute } from "./routes/comments";
import { healthRoute } from "./routes/health";
import { imagesRoute } from "./routes/images";
import { meRoute } from "./routes/me";
import { postsRoute } from "./routes/posts";
import { reactionsRoute } from "./routes/reactions";
import { sessionRoute } from "./routes/session";
import { usersRoute } from "./routes/users";
import type { AppEnv, Bindings } from "./types";

const app = new Hono<AppEnv>()
  // ── 全リクエスト共通のミドルウェア ──
  .use(logger())
  .use(secureHeaders())
  // CSRF 対策(フェーズ7): 別のサイトのページから、利用者の Cookie 付きで書き込みを送らせる攻撃を防ぐ。
  // フォーム形式(multipart など)の POST に、Origin か Sec-Fetch-Site が同じサイトであることを求める。
  // JSON の POST は、別のサイトからは CORS の事前確認なしに送れないので、もともと防げている
  .use("/api/*", csrf())
  // DB クライアントを作って c.set しておく。各ルートは c.get("db") で取り出す
  .use(async (c, next) => {
    c.set("db", createDb(c.env.DB));
    await next();
  })
  // Cookie からユーザーを特定して c.set("user", ...)。DB を使うので上の後に置く
  .use(session);

// ── ルート ──
// メソッドチェーンでつなぐと、ルートの型が AppType に積み上がる(Hono RPC のため)
const routes = app
  .basePath("/api")
  .route("/health", healthRoute)
  .route("/session", sessionRoute)
  .route("/me", meRoute)
  .route("/posts", postsRoute)
  // マウント先のパスに :id を含めると、子のルートからも c.req.param("id") で取れる
  .route("/posts/:id/reactions", reactionsRoute)
  .route("/posts/:id/comments", postCommentsRoute)
  .route("/comments", commentsRoute)
  .route("/users", usersRoute);

// 管理画面のページは一般用の Worker では見せない(管理者用 Worker でだけ配信する)
app.get("/admin", (c) => c.text("Not Found", 404));
app.get("/admin/*", (c) => c.text("Not Found", 404));

// 画像の配信(/img/*)。フロントは <img src> で読むだけなので、RPC の型には含めない
app.route("/img", imagesRoute);

// 未定義の /api/* は JSON で 404 を返す
app.notFound((c) => c.json({ error: "not_found" }, 404));

// 想定外のエラー。詳細はログにだけ出し、利用者には返さない
app.onError((err, c) => {
  // ミドルウェアが意図して投げた HTTP エラー(csrf() の 403 など)は、そのまま返す
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.json({ error: "internal_error" }, 500);
});

/** フロントが hc<AppType>() で使う、API 全体の型 */
export type AppType = typeof routes;

// 注意: Worker のエントリーファイルの名前付き export は、wrangler が「エントリーポイント」
// (ExportedHandler やクラス)として読み込もうとする。定数などを export すると起動に失敗するので、
// テストで使う関数や定数は別ファイル(lib/cleanup.ts)に置いている。
export { app };

// Worker として公開するもの: fetch(リクエスト)と scheduled(定期実行)
export default {
  fetch: app.fetch,
  scheduled,
} satisfies ExportedHandler<Bindings>;
