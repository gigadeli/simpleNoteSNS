/**
 * Zod スキーマ = 「データの形」と「入力チェック」を1か所で定義したもの。
 * - API 側: リクエストのチェックに使う(@hono/zod-validator)
 * - フロント側: フォームのチェックや型として使う
 */
import { z } from "zod";
import {
  MAX_COMMENT_LENGTH,
  MAX_POST_LENGTH,
  MAX_SEARCH_LENGTH,
  REACTIONS,
  TIMELINE_PERIODS,
} from "./constants";
import { countGraphemes } from "./text";

/** 投稿本文。前後の空白を取り除き、書記素で200文字以内か確認する */
export const postBodySchema = z
  .string()
  .trim()
  .refine((s) => countGraphemes(s) <= MAX_POST_LENGTH, {
    message: `${MAX_POST_LENGTH}文字以内で入力してください`,
  });

/** フェーズ1の動作確認用: GET /api/health のレスポンス */
export const healthResponseSchema = z.object({
  ok: z.literal(true),
  db: z.object({
    users: z.number(),
    posts: z.number(),
  }),
  now: z.number(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** 画面に出してよいユーザー情報(内部の status などは含めない) */
export const publicUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.number(), // unix ミリ秒
});
export type PublicUser = z.infer<typeof publicUserSchema>;

/** POST /api/session のレスポンス */
export const sessionResponseSchema = z.object({
  user: publicUserSchema,
  created: z.boolean(), // true = 今回新しくユーザーを作った
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;

// ─────────────────────────────────────────────
// 投稿(フェーズ3)
// ─────────────────────────────────────────────

/** タイムライン1ページあたりの件数 */
export const TIMELINE_PAGE_SIZE = 20;

// POST /api/posts のリクエストは multipart/form-data(画像ファイルを含む)なので、
// File 型を扱えるサーバー側(apps/api/src/lib/post-form.ts)でスキーマを定義している。

/**
 * GET /api/posts のクエリ文字列。
 * URL のクエリは必ず文字列で届くので、limit は z.coerce で数値に変換する。
 */
export const timelineQuerySchema = z.object({
  cursor: z.string().optional(), // この ID より古い投稿を返す(未指定なら最新から)
  limit: z.coerce.number().int().min(1).max(50).default(TIMELINE_PAGE_SIZE),
  // ── 絞り込み(どれも省略可。複数指定すると AND) ──
  mine: z.literal("1").optional(), // 自分の投稿だけ
  images: z.literal("1").optional(), // 画像付きだけ
  // 本文に含まれる文字。前後の空白は除き、空なら指定なしと同じ
  q: z
    .string()
    .trim()
    .max(MAX_SEARCH_LENGTH)
    .optional()
    .transform((s) => s || undefined),
  period: z.enum(TIMELINE_PERIODS).optional(), // 投稿日時の範囲(今から遡る)
});
export type TimelineQuery = z.input<typeof timelineQuerySchema>;

/** 投稿の画像(フェーズ4で中身が入る) */
export const postImageSchema = z.object({
  url: z.string(),
  width: z.number(),
  height: z.number(),
});

/** 画面に出す投稿1件 */
export const postSchema = z.object({
  id: z.string(),
  body: z.string(),
  author: publicUserSchema.pick({ id: true, name: true }),
  images: z.array(postImageSchema),
  reactionCounts: z.record(z.string(), z.number()),
  myReactions: z.array(z.string()), // 自分が付けたリアクション(フェーズ5で使う)
  commentCount: z.number(),
  createdAt: z.number(),
});
export type Post = z.infer<typeof postSchema>;

/** GET /api/posts のレスポンス */
export const timelineResponseSchema = z.object({
  items: z.array(postSchema),
  nextCursor: z.string().nullable(), // null = これ以上古い投稿はない
});
export type TimelineResponse = z.infer<typeof timelineResponseSchema>;

// ─────────────────────────────────────────────
// リアクション(フェーズ5)
// ─────────────────────────────────────────────

/** URL の :emoji。決められた絵文字以外は受け付けない */
export const reactionParamSchema = z.object({
  id: z.string(),
  emoji: z.enum(REACTIONS),
});

/** PUT / DELETE /api/posts/:id/reactions/:emoji のレスポンス(更新後の状態) */
export const reactionStateSchema = z.object({
  reactionCounts: z.record(z.string(), z.number()),
  myReactions: z.array(z.string()),
});
export type ReactionState = z.infer<typeof reactionStateSchema>;

// ─────────────────────────────────────────────
// コメント(フェーズ5)
// ─────────────────────────────────────────────

/** コメント一覧1ページあたりの件数 */
export const COMMENTS_PAGE_SIZE = 20;

export const createCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, { message: "コメントを入力してください" })
    .refine((s) => countGraphemes(s) <= MAX_COMMENT_LENGTH, {
      message: `${MAX_COMMENT_LENGTH}文字以内で入力してください`,
    }),
});

export const commentsQuerySchema = z.object({
  cursor: z.string().optional(), // この ID より新しいコメントを返す(コメントは古い順に並べる)
});

export const commentSchema = z.object({
  id: z.string(),
  postId: z.string(),
  body: z.string(),
  author: publicUserSchema.pick({ id: true, name: true }),
  createdAt: z.number(),
});
export type Comment = z.infer<typeof commentSchema>;

export const commentsResponseSchema = z.object({
  items: z.array(commentSchema),
  nextCursor: z.string().nullable(),
});
export type CommentsResponse = z.infer<typeof commentsResponseSchema>;

/** POST /api/posts/:id/comments のレスポンス */
export const createCommentResponseSchema = z.object({
  comment: commentSchema,
  commentCount: z.number(), // 更新後のコメント数
});
export type CreateCommentResponse = z.infer<typeof createCommentResponseSchema>;

// ─────────────────────────────────────────────
// ユーザー詳細
// ─────────────────────────────────────────────

/** GET /api/users/:id のレスポンス。件数は削除済みの投稿・コメントを含めない */
export const userProfileResponseSchema = z.object({
  user: publicUserSchema,
  counts: z.object({
    posts: z.number(), // 投稿した数
    comments: z.number(), // 書いたコメントの数
    reactionsGiven: z.number(), // ほかの投稿に付けたリアクションの数
    reactionsReceived: z.number(), // 自分の投稿に付いたリアクションの数
  }),
});
export type UserProfileResponse = z.infer<typeof userProfileResponseSchema>;
