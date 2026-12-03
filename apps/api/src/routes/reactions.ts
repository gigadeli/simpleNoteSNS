/**
 * リアクション API
 *   PUT    /api/posts/:id/reactions/:emoji  付ける(何度送っても結果は同じ)
 *   DELETE /api/posts/:id/reactions/:emoji  外す(何度送っても結果は同じ)
 *
 * 「付ける / 外す」を POST(トグル)ではなく PUT / DELETE にしている理由:
 * 通信が不安定で同じリクエストが2回届いても、結果が変わらない(冪等)。
 * トグルだと、2回届くと「付けて外した」ことになってしまう。
 *
 * 集計値 posts.reaction_counts(JSON)の更新方法は docs/learn/phase5.md を参照。
 */
import { type ReactionState, reactionParamSchema } from "@app/shared";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/client";
import { posts, reactions } from "../db/schema";
import { postExists } from "../lib/posts";
import { validate } from "../lib/validator";
import { rateLimit, userKey } from "../middleware/rate-limit";
import { requireActiveUser } from "../middleware/session";
import type { AppEnv } from "../types";

/**
 * posts.reaction_counts の、ある絵文字の数を reactions テーブルから数え直す SQL。
 *
 * JavaScript で「読んで +1 して書く」と、2人が同時に押したときに片方の +1 が消える
 * (lost update)。SQL の UPDATE の中で数え直せば、D1 が1文ずつ順番に実行するので食い違わない。
 * 0 になった絵文字は JSON から消す。
 */
function recountReaction(db: Db, postId: string, emoji: string) {
  const path = `$."${emoji}"`; // JSON パス。emoji は決められた6種類だけなので安全
  const count = sql`(SELECT count(*) FROM ${reactions} WHERE ${reactions.postId} = ${postId} AND ${reactions.emoji} = ${emoji})`;
  return db
    .update(posts)
    .set({
      reactionCounts: sql`CASE WHEN ${count} = 0
        THEN json_remove(${posts.reactionCounts}, ${path})
        ELSE json_set(${posts.reactionCounts}, ${path}, ${count}) END`,
    })
    .where(eq(posts.id, postId))
    .returning({ reactionCounts: posts.reactionCounts });
}

function selectMyReactions(db: Db, postId: string, userId: string) {
  return db
    .select({ emoji: reactions.emoji })
    .from(reactions)
    .where(and(eq(reactions.postId, postId), eq(reactions.userId, userId)));
}

export const reactionsRoute = new Hono<AppEnv>()
  .put(
    "/:emoji",
    requireActiveUser,
    rateLimit("RL_REACTION", userKey),
    validate("param", reactionParamSchema),
    async (c) => {
      const { id: postId, emoji } = c.req.valid("param");
      const user = c.get("user");
      const db = c.get("db");
      if (!(await postExists(db, postId))) return c.json({ error: "not_found" as const }, 404);

      // 3つの文を1回の通信で、トランザクションとして実行する
      const [, updated, mine] = await db.batch([
        // 複合主キー (post_id, user_id, emoji) が重複したら何もしない = 2回押しても1つのまま
        db
          .insert(reactions)
          .values({ postId, userId: user.id, emoji, createdAt: new Date() })
          .onConflictDoNothing(),
        recountReaction(db, postId, emoji),
        selectMyReactions(db, postId, user.id),
      ]);

      const body: ReactionState = {
        reactionCounts: updated[0]?.reactionCounts ?? {},
        myReactions: mine.map((r) => r.emoji),
      };
      return c.json(body, 200);
    },
  )

  .delete(
    "/:emoji",
    requireActiveUser,
    rateLimit("RL_REACTION", userKey),
    validate("param", reactionParamSchema),
    async (c) => {
      const { id: postId, emoji } = c.req.valid("param");
      const user = c.get("user");
      const db = c.get("db");
      if (!(await postExists(db, postId))) return c.json({ error: "not_found" as const }, 404);

      const [, updated, mine] = await db.batch([
        db
          .delete(reactions)
          .where(
            and(
              eq(reactions.postId, postId),
              eq(reactions.userId, user.id),
              eq(reactions.emoji, emoji),
            ),
          ),
        recountReaction(db, postId, emoji),
        selectMyReactions(db, postId, user.id),
      ]);

      const body: ReactionState = {
        reactionCounts: updated[0]?.reactionCounts ?? {},
        myReactions: mine.map((r) => r.emoji),
      };
      return c.json(body, 200);
    },
  );
