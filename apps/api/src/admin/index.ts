/**
 * 管理者用 Worker のエントリーポイント(wrangler.admin.jsonc)。
 *
 * 一般用 Worker とは別の Worker として動かし、Worker 全体を Cloudflare Access で守る。
 *   - 一般用: https://simple-note-sns.<account>.workers.dev        … 誰でも見られる
 *   - 管理用: https://simple-note-sns-admin.<account>.workers.dev  … Access でログインした人だけ
 * D1 と R2 は同じものをバインドしているので、同じデータを見て操作できる。
 *
 * 一般用 Worker には管理用の API が1つも存在しないので、そちらから管理操作をされる心配がない。
 */
import { Hono } from "hono";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { createDb } from "../db/client";
import { imagesRoute } from "../routes/images";
import { requireAdmin } from "./access";
import { logsRoute } from "./routes/logs";
import { adminCommentsRoute, adminPostsRoute } from "./routes/posts";
import { signalsRoute } from "./routes/signals";
import { statsRoute } from "./routes/stats";
import { usersRoute } from "./routes/users";
import type { AdminEnv } from "./types";

const app = new Hono<AdminEnv>()
  .use(logger())
  .use(secureHeaders())
  .use(async (c, next) => {
    c.set("db", createDb(c.env.DB));
    await next();
  });

// 管理画面のトップは /admin(Next.js の静的ページ)
app.get("/", (c) => c.redirect("/admin"));

// 画像(管理画面でも投稿の画像を表示するため)
app.route("/img", imagesRoute);

const routes = app
  .basePath("/api/admin")
  .use(requireAdmin) // /api/admin/* はすべて管理者のみ
  .route("/stats", statsRoute)
  .route("/users", usersRoute)
  .route("/posts", adminPostsRoute)
  .route("/comments", adminCommentsRoute)
  .route("/logs", logsRoute)
  .route("/signals", signalsRoute);

app.notFound((c) => c.json({ error: "not_found" }, 404));
app.onError((err, c) => {
  console.error(err);
  return c.json({ error: "internal_error" }, 500);
});

/** 管理画面(apps/web/app/admin)が hc<AdminAppType>() で使う型 */
export type AdminAppType = typeof routes;

export default app;
