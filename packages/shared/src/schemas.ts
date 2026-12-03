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
