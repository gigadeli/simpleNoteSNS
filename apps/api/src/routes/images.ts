/**
 * GET /img/posts/{postId}/{imageId}.webp — R2 の画像を配信する
 *
 * - 画像は一度保存したら中身が変わらない(変えるときは新しいキーで保存する)ので、
 *   `Cache-Control: immutable` で「1年間、問い合わせずにキャッシュを使ってよい」と伝える。
 *   2回目以降はブラウザのキャッシュから表示され、Worker のリクエスト数も R2 の読み取り回数も増えない。
 * - ブラウザが ETag 付きで問い合わせてきたら(If-None-Match)、R2 の条件付き取得で
 *   変わっていなければ本体を送らず 304 を返す。
 *
 * Cache API(caches.default)は今は使わない: *.workers.dev のドメインでは効かないとされているため
 * (デプロイ時に確認する)。独自ドメインを使うようになったら検討する。
 */
import { Hono } from "hono";
import { IMAGE_KEY_PATTERN } from "../lib/image";
import type { AppEnv } from "../types";

export const imagesRoute = new Hono<AppEnv>().get("/:key{.+}", async (c) => {
  const key = c.req.param("key");
  // 想定した形のキーだけを受け付ける(バケット内のほかのファイルを読ませない)
  if (!IMAGE_KEY_PATTERN.test(key)) return c.notFound();

  // onlyIf: リクエストの If-None-Match などの条件を R2 にそのまま渡す
  const object = await c.env.IMAGES.get(key, { onlyIf: c.req.raw.headers });
  if (!object) return c.notFound();

  const headers = new Headers();
  object.writeHttpMetadata(headers); // 保存時の Content-Type などを書き込む
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");

  // 条件に合った(= ブラウザのキャッシュと同じ)場合、R2 は本体(body)なしで返す
  if (!("body" in object)) return new Response(null, { status: 304, headers });

  return new Response(object.body, { headers });
});
