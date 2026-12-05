/**
 * 投稿 API
 *   GET    /api/posts?cursor=&limit=  タイムライン(新しい順・カーソル方式)
 *          &mine=1&images=1&q=&period=   絞り込み(どれも省略可。複数指定すると AND)
 *   POST   /api/posts                 投稿する(本文 + 画像2枚まで。multipart/form-data)
 *   DELETE /api/posts/:id             自分の投稿を削除する(論理削除)
 */
import {
  IMAGE_MAX_EDGE,
  type Post,
  TIMELINE_PERIOD_MS,
  type TimelineResponse,
  timelineQuerySchema,
} from "@app/shared";
import { and, asc, desc, eq, exists, gte, inArray, isNull, lt, type SQL, sql } from "drizzle-orm";
import { Hono } from "hono";
import { encodeTime } from "ulid";
import type { Db } from "../db/client";
import { postImages, posts, reactions, users } from "../db/schema";
import { newId } from "../lib/id";
import { type ImageInfo, imageKey, inspectImage } from "../lib/image";
import { createPostFormSchema } from "../lib/post-form";
import { deletePostImagesLater } from "../lib/posts";
import { validate } from "../lib/validator";
import { rateLimit, userKey } from "../middleware/rate-limit";
import { requireActiveUser, requireUser } from "../middleware/session";
import { traceUser } from "../middleware/trace";
import type { AppEnv } from "../types";

export const postsRoute = new Hono<AppEnv>()
  // ── タイムライン ──
  .get("/", validate("query", timelineQuerySchema), async (c) => {
    const { cursor, limit, mine: onlyMine, images: withImages, q, period } = c.req.valid("query");
    const db = c.get("db");
    const me = c.get("user");

    // 「自分の投稿だけ」はユーザーが決まっていないと何も出せない
    if (onlyMine && !me)
      return c.json({ items: [], nextCursor: null } satisfies TimelineResponse, 200);

    const filters: (SQL | undefined)[] = [
      isNull(posts.deletedAt),
      cursor ? lt(posts.id, cursor) : undefined,
      // idx_posts_user(user_id, id)が使える
      onlyMine && me ? eq(posts.userId, me.id) : undefined,
      withImages
        ? exists(db.select({ one: sql`1` }).from(postImages).where(eq(postImages.postId, posts.id)))
        : undefined,
      // LIKE の % と _ は「任意の文字」の意味になるので、\ を付けてただの文字として探す
      q ? sql`${posts.body} LIKE ${`%${escapeLike(q)}%`} ESCAPE '\\'` : undefined,
      // 期間は created_at ではなく id で比べる。ULID の先頭10文字は作成時刻なので、
      // 「その時刻の最小の ULID」以上 = その時刻以降に作られた投稿。主キーの並びがそのまま使える
      period
        ? gte(
            posts.id,
            `${encodeTime(Date.now() - TIMELINE_PERIOD_MS[period], 10)}0000000000000000`,
          )
        : undefined,
    ];

    // カーソル方式のページング:
    //   「id < cursor」で前のページの続きから取る。ULID は時刻順なので id の降順 = 新しい順。
    //   1件多く(limit + 1)取って、余りがあれば「次のページがある」と分かる(count(*) が不要)。
    const rows = await db
      .select({ post: posts, author: { id: users.id, name: users.name } })
      .from(posts)
      .innerJoin(users, eq(posts.userId, users.id))
      .where(and(...filters))
      .orderBy(desc(posts.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const ids = page.map((r) => r.post.id);

    // 画像と「自分のリアクション」は、投稿ごとに取ると N+1 クエリになるので、
    // IN (...) で1回ずつまとめて取り、あとで投稿に振り分ける
    const [images, mine] = await Promise.all([
      fetchImages(db, ids),
      me ? fetchMyReactions(db, ids, me.id) : Promise.resolve([]),
    ]);

    const items: Post[] = page.map(({ post, author }) => ({
      id: post.id,
      body: post.body,
      author,
      images: images
        .filter((img) => img.postId === post.id)
        .map((img) => ({ url: `/img/${img.r2Key}`, width: img.width, height: img.height })),
      reactionCounts: post.reactionCounts,
      myReactions: mine.filter((r) => r.postId === post.id).map((r) => r.emoji),
      commentCount: post.commentCount,
      createdAt: post.createdAt.getTime(),
    }));

    const body: TimelineResponse = {
      items,
      nextCursor: hasMore ? (page.at(-1)?.post.id ?? null) : null,
    };
    return c.json(body, 200);
  })

  // ── 投稿する(multipart/form-data) ──
  // ミドルウェアの順番(フェーズ7):
  //   ログイン確認 → レート制限 → 痕跡の記録と BAN の照合 → BAN の確認 → 入力チェック
  //   軽いものを先に置き、無駄な処理(外部 API の呼び出しや DB への書き込み)を減らす
  .post(
    "/",
    requireUser,
    rateLimit("RL_POST", userKey),
    traceUser,
    requireActiveUser,
    validate("form", createPostFormSchema),
    async (c) => {
      // ここに来た時点で、本文は trim 済み・200文字以内、画像は2枚以内・1枚1MB以内が保証されている
      const { body, "images[]": files } = c.req.valid("form");
      const user = c.get("user");

      // 1. ファイルの中身を確かめる: 種類はマジックバイトで、幅・高さはファイルのヘッダーから読む。
      //    ブラウザは長辺 IMAGE_MAX_EDGE(1600px)以下に縮小してから送るので、それより大きいものは受け付けない
      const infos: { bytes: ArrayBuffer; info: ImageInfo }[] = [];
      for (const file of files) {
        const bytes = await file.arrayBuffer();
        const info = inspectImage(new Uint8Array(bytes));
        if (!info || info.width < 1 || info.height < 1) {
          return c.json({ error: "unsupported_image" as const }, 400);
        }
        if (Math.max(info.width, info.height) > IMAGE_MAX_EDGE) {
          return c.json({ error: "image_too_large" as const }, 400);
        }
        infos.push({ bytes, info });
      }

      const now = new Date();
      const postId = newId();
      const images = infos.map(({ bytes, info }, i) => {
        const id = newId();
        return {
          bytes,
          info,
          row: {
            id,
            postId,
            r2Key: imageKey(postId, id, info.ext),
            width: info.width,
            height: info.height,
            position: i,
          },
        };
      });

      // 2. 先に R2 へ画像を保存する
      await Promise.all(
        images.map(({ bytes, info, row }) =>
          c.env.IMAGES.put(row.r2Key, bytes, {
            httpMetadata: { contentType: info.contentType },
          }),
        ),
      );

      // 3. D1 に投稿と画像の行を入れる。失敗したら、R2 に置いた画像を消す。
      //    (R2 と D1 をまたぐトランザクションはないので、失敗時の後始末を自分で書く)
      const db = c.get("db");
      try {
        const insertPost = db
          .insert(posts)
          .values({ id: postId, userId: user.id, body, createdAt: now });
        if (images.length > 0) {
          await db.batch([insertPost, db.insert(postImages).values(images.map((img) => img.row))]);
        } else {
          await insertPost;
        }
      } catch (err) {
        await c.env.IMAGES.delete(images.map((img) => img.row.r2Key));
        throw err;
      }

      const created: Post = {
        id: postId,
        body,
        author: { id: user.id, name: user.name },
        images: images.map(({ row }) => ({
          url: `/img/${row.r2Key}`,
          width: row.width,
          height: row.height,
        })),
        reactionCounts: {},
        myReactions: [],
        commentCount: 0,
        createdAt: now.getTime(),
      };
      return c.json(created, 201);
    },
  )

  // ── 自分の投稿を削除する ──
  .delete("/:id", requireUser, async (c) => {
    const db = c.get("db");
    const user = c.get("user");
    const id = c.req.param("id");

    const post = await db
      .select({ userId: posts.userId })
      .from(posts)
      .where(and(eq(posts.id, id), isNull(posts.deletedAt)))
      .get();

    if (!post) return c.json({ error: "not_found" }, 404);
    if (post.userId !== user.id) return c.json({ error: "forbidden" }, 403);

    // 論理削除: 行は消さずに deleted_at を入れる(管理画面で経緯を確認できるように)
    await db.update(posts).set({ deletedAt: new Date() }).where(eq(posts.id, id));

    await deletePostImagesLater(db, c.env.IMAGES, c.executionCtx, id);
    return c.body(null, 204);
  });

function fetchImages(db: Db, postIds: string[]) {
  if (postIds.length === 0) return Promise.resolve([]);
  return db
    .select()
    .from(postImages)
    .where(inArray(postImages.postId, postIds))
    .orderBy(asc(postImages.position));
}

function fetchMyReactions(db: Db, postIds: string[], userId: string) {
  if (postIds.length === 0) return Promise.resolve([]);
  return db
    .select({ postId: reactions.postId, emoji: reactions.emoji })
    .from(reactions)
    .where(and(eq(reactions.userId, userId), inArray(reactions.postId, postIds)));
}

/** LIKE の特殊文字(% _ と、エスケープに使う \ 自身)の前に \ を付ける */
function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
