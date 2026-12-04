/**
 * GET /api/users/:id — ユーザー詳細(名前・登録日と、投稿・コメント・リアクションの件数)
 *
 * 件数は、タイムラインに出ているものだけを数える(削除済みの投稿・コメントと、
 * 削除済みの投稿に付いたリアクションは数えない)。
 * 4つの件数は互いに関係しないので、同時に問い合わせる。
 */
import type { UserProfileResponse } from "@app/shared";
import { and, count, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { comments, posts, reactions, users } from "../db/schema";
import { toPublicUser } from "../lib/public-user";
import { validate } from "../lib/validator";
import type { AppEnv } from "../types";

const userIdParam = z.object({ id: z.string().min(1).max(64) });

export const usersRoute = new Hono<AppEnv>().get(
  "/:id",
  validate("param", userIdParam),
  async (c) => {
    const { id } = c.req.valid("param");
    const db = c.get("db");

    const user = await db.select().from(users).where(eq(users.id, id)).get();
    if (!user) return c.json({ error: "not_found" as const }, 404);

    const [postCount, commentCount, given, received] = await Promise.all([
      // idx_posts_user(user_id, id)
      db
        .select({ n: count() })
        .from(posts)
        .where(and(eq(posts.userId, id), isNull(posts.deletedAt)))
        .get(),
      // idx_comments_user(user_id)
      db
        .select({ n: count() })
        .from(comments)
        .where(and(eq(comments.userId, id), isNull(comments.deletedAt)))
        .get(),
      // idx_reactions_user(user_id) で自分のリアクションを引き、投稿が残っているものだけ数える
      db
        .select({ n: count() })
        .from(reactions)
        .innerJoin(posts, eq(reactions.postId, posts.id))
        .where(and(eq(reactions.userId, id), isNull(posts.deletedAt)))
        .get(),
      // 自分の投稿(idx_posts_user)に付いたリアクション(主キーの先頭が post_id)
      db
        .select({ n: count() })
        .from(posts)
        .innerJoin(reactions, eq(reactions.postId, posts.id))
        .where(and(eq(posts.userId, id), isNull(posts.deletedAt)))
        .get(),
    ]);

    const body: UserProfileResponse = {
      user: toPublicUser(user),
      counts: {
        posts: postCount?.n ?? 0,
        comments: commentCount?.n ?? 0,
        reactionsGiven: given?.n ?? 0,
        reactionsReceived: received?.n ?? 0,
      },
    };
    return c.json(body, 200);
  },
);
