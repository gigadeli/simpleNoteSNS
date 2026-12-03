/**
 * Zod スキーマ = 「データの形」と「入力チェック」を1か所で定義したもの。
 * - API 側: リクエストのチェックに使う(@hono/zod-validator)
 * - フロント側: フォームのチェックや型として使う
 */
import { z } from "zod";
import { MAX_POST_LENGTH } from "./constants";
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

/**
 * POST /api/posts のリクエスト(フェーズ3はテキストのみ。画像はフェーズ4で multipart にする)
 * 本文は空にできない(フェーズ4で「画像があれば本文は空でもよい」に変える)
 */
export const createPostSchema = z.object({
  body: postBodySchema.refine((s) => s.length > 0, { message: "本文を入力してください" }),
});
export type CreatePostInput = z.infer<typeof createPostSchema>;

/**
 * GET /api/posts のクエリ文字列。
 * URL のクエリは必ず文字列で届くので、limit は z.coerce で数値に変換する。
 */
export const timelineQuerySchema = z.object({
  cursor: z.string().optional(), // この ID より古い投稿を返す(未指定なら最新から)
  limit: z.coerce.number().int().min(1).max(50).default(TIMELINE_PAGE_SIZE),
});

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
