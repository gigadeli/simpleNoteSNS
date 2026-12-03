/**
 * GET    /api/admin/posts?q=&userId=&cursor=  投稿の検索・一覧(削除済みも含む、新しい順)
 * GET    /api/admin/posts/:id/comments        投稿のコメント(削除済みも含む)
 * DELETE /api/admin/posts/:id                 投稿を削除(R2 の画像も消す)
 * DELETE /api/admin/comments/:id              コメントを削除 ※ index.ts で /comments にマウント
 */
import { and, asc, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { comments, postImages, posts, users } from "../../db/schema";
import { deletePostImagesLater, recountComments } from "../../lib/posts";
import { validate } from "../../lib/validator";
import { containsText, insertAdminLog } from "../lib";
import type { AdminEnv } from "../types";

const PAGE_SIZE = 30;

const listQuery = z.object({
  q: z.string().trim().max(200).optional(),
  userId: z.string().optional(),
  cursor: z.string().optional(),
});

const ms = (d: Date | null) => (d ? d.getTime() : null);

export const adminPostsRoute = new Hono<AdminEnv>()
  .get("/", validate("query", listQuery), async (c) => {
    const { q, userId, cursor } = c.req.valid("query");
    const db = c.get("db");

    const rows = await db
      .select({
        post: posts,
        author: { id: users.id, name: users.name, status: users.status },
      })
      .from(posts)
      .innerJoin(users, eq(posts.userId, users.id))
      .where(
        and(
          q ? containsText(posts.body, q) : undefined,
          userId ? eq(posts.userId, userId) : undefined,
          cursor ? lt(posts.id, cursor) : undefined,
        ),
      )
      .orderBy(desc(posts.id))
      .limit(PAGE_SIZE + 1);

    const hasMore = rows.length > PAGE_SIZE;
    const page = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
    const ids = page.map((r) => r.post.id);
    const images =
      ids.length > 0
        ? await db
            .select()
            .from(postImages)
            .where(inArray(postImages.postId, ids))
            .orderBy(asc(postImages.position))
        : [];

    return c.json(
      {
        items: page.map(({ post, author }) => ({
          id: post.id,
          body: post.body,
          author,
          images: images
            .filter((img) => img.postId === post.id)
            .map((img) => ({ url: `/img/${img.r2Key}`, width: img.width, height: img.height })),
          reactionCounts: post.reactionCounts,
          commentCount: post.commentCount,
          createdAt: post.createdAt.getTime(),
          deletedAt: ms(post.deletedAt),
        })),
        nextCursor: hasMore ? (page.at(-1)?.post.id ?? null) : null,
      },
      200,
    );
  })

  .get("/:id/comments", async (c) => {
    const rows = await c
      .get("db")
      .select({ comment: comments, author: { id: users.id, name: users.name } })
      .from(comments)
      .innerJoin(users, eq(comments.userId, users.id))
      .where(eq(comments.postId, c.req.param("id")))
      .orderBy(asc(comments.id))
      .limit(200);
    return c.json(
      {
        items: rows.map(({ comment, author }) => ({
          id: comment.id,
          body: comment.body,
          author,
          createdAt: comment.createdAt.getTime(),
          deletedAt: ms(comment.deletedAt),
        })),
      },
      200,
    );
  })

  .delete("/:id", async (c) => {
    const id = c.req.param("id");
    const db = c.get("db");
    const post = await db
      .select({ id: posts.id })
      .from(posts)
      .where(and(eq(posts.id, id), isNull(posts.deletedAt)))
      .get();
    if (!post) return c.json({ error: "not_found" as const }, 404);

    await db.batch([
      db.update(posts).set({ deletedAt: new Date() }).where(eq(posts.id, id)),
      insertAdminLog(db, c.get("adminEmail"), "delete_post", id),
    ]);
    await deletePostImagesLater(db, c.env.IMAGES, c.executionCtx, id);
    return c.json({ id }, 200);
  });

export const adminCommentsRoute = new Hono<AdminEnv>().delete("/:id", async (c) => {
  const id = c.req.param("id");
  const db = c.get("db");
  const comment = await db
    .select({ postId: comments.postId })
    .from(comments)
    .where(and(eq(comments.id, id), isNull(comments.deletedAt)))
    .get();
  if (!comment) return c.json({ error: "not_found" as const }, 404);

  await db.batch([
    db.update(comments).set({ deletedAt: new Date() }).where(eq(comments.id, id)),
    recountComments(db, comment.postId),
    insertAdminLog(db, c.get("adminEmail"), "delete_comment", id),
  ]);
  return c.json({ id }, 200);
});
