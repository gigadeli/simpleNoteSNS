/**
 * コメント API
 *   GET    /api/posts/:id/comments?cursor=  コメント一覧(古い順・カーソル方式)
 *   POST   /api/posts/:id/comments          コメントする
 *   DELETE /api/comments/:id                自分のコメントを削除する(論理削除)
 *
 * posts.comment_count(集計値)は、コメントの追加・削除と同じ batch の中で
 * comments テーブルから数え直す。
 */
import {
  COMMENTS_PAGE_SIZE,
  type Comment,
  type CommentsResponse,
  type CreateCommentResponse,
  commentsQuerySchema,
  createCommentSchema,
} from "@app/shared";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/client";
import { comments, posts, users } from "../db/schema";
import { newId } from "../lib/id";
import { postExists } from "../lib/posts";
import { validate } from "../lib/validator";
import { requireActiveUser, requireUser } from "../middleware/session";
import type { AppEnv } from "../types";

const postIdParam = z.object({ id: z.string() });

/** posts.comment_count を、削除されていないコメントの数で更新する */
function recountComments(db: Db, postId: string) {
  return db
    .update(posts)
    .set({
      commentCount: sql`(SELECT count(*) FROM ${comments} WHERE ${comments.postId} = ${postId} AND ${comments.deletedAt} IS NULL)`,
    })
    .where(eq(posts.id, postId))
    .returning({ commentCount: posts.commentCount });
}

/** /api/posts/:id/comments にマウントする */
export const postCommentsRoute = new Hono<AppEnv>()
  .get("/", validate("param", postIdParam), validate("query", commentsQuerySchema), async (c) => {
    const { id: postId } = c.req.valid("param");
    const { cursor } = c.req.valid("query");
    const db = c.get("db");

    // コメントは会話なので「古い順」。カーソルは「この ID より新しいもの」
    const rows = await db
      .select({ comment: comments, author: { id: users.id, name: users.name } })
      .from(comments)
      .innerJoin(users, eq(comments.userId, users.id))
      .where(
        and(
          eq(comments.postId, postId),
          isNull(comments.deletedAt),
          cursor ? gt(comments.id, cursor) : undefined,
        ),
      )
      .orderBy(asc(comments.id))
      .limit(COMMENTS_PAGE_SIZE + 1);

    const hasMore = rows.length > COMMENTS_PAGE_SIZE;
    const page = hasMore ? rows.slice(0, COMMENTS_PAGE_SIZE) : rows;
    const body: CommentsResponse = {
      items: page.map(({ comment, author }) => toComment(comment, author)),
      nextCursor: hasMore ? (page.at(-1)?.comment.id ?? null) : null,
    };
    return c.json(body, 200);
  })

  .post(
    "/",
    requireActiveUser,
    validate("param", postIdParam),
    validate("json", createCommentSchema),
    async (c) => {
      const { id: postId } = c.req.valid("param");
      const { body } = c.req.valid("json");
      const user = c.get("user");
      const db = c.get("db");
      if (!(await postExists(db, postId))) return c.json({ error: "not_found" as const }, 404);

      const row = { id: newId(), postId, userId: user.id, body, createdAt: new Date() };
      const [, updated] = await db.batch([
        db.insert(comments).values(row),
        recountComments(db, postId),
      ]);

      const res: CreateCommentResponse = {
        comment: toComment(row, { id: user.id, name: user.name }),
        commentCount: updated[0]?.commentCount ?? 0,
      };
      return c.json(res, 201);
    },
  );

/** /api/comments にマウントする */
export const commentsRoute = new Hono<AppEnv>().delete("/:id", requireUser, async (c) => {
  const db = c.get("db");
  const user = c.get("user");
  const id = c.req.param("id");

  const comment = await db
    .select({ userId: comments.userId, postId: comments.postId })
    .from(comments)
    .where(and(eq(comments.id, id), isNull(comments.deletedAt)))
    .get();
  if (!comment) return c.json({ error: "not_found" as const }, 404);
  if (comment.userId !== user.id) return c.json({ error: "forbidden" as const }, 403);

  const [, updated] = await db.batch([
    db.update(comments).set({ deletedAt: new Date() }).where(eq(comments.id, id)),
    recountComments(db, comment.postId),
  ]);
  return c.json({ commentCount: updated[0]?.commentCount ?? 0 }, 200);
});

function toComment(
  row: { id: string; postId: string; body: string; createdAt: Date },
  author: { id: string; name: string },
): Comment {
  return {
    id: row.id,
    postId: row.postId,
    body: row.body,
    author,
    createdAt: row.createdAt.getTime(),
  };
}
