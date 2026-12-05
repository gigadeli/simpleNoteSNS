/**
 * API エラーの扱い。
 *
 * レスポンスの変換には Hono 公式の parseResponse()(hono/client)を使う:
 *   const data = await parseResponse(api.api.posts.$get());
 *   - 成功(2xx)なら JSON を返す。型は「成功時のレスポンス」だけに絞られる
 *   - 失敗(4xx/5xx)なら DetailedError を投げる
 *
 * TanStack Query は「Promise が reject されたら失敗」と判定する。
 * fetch は 4xx でも reject しないので、例外に変換しておくことが大事。
 */
import { DetailedError } from "hono/client";

export { parseResponse } from "hono/client";

/** API が返したエラーコード(例: "banned", "validation_error")を取り出す */
export function errorCode(err: unknown): string | undefined {
  if (err instanceof DetailedError) {
    const data = (err.detail as { data?: { error?: string } } | undefined)?.data;
    return data?.error;
  }
  return undefined;
}

/** エラーを画面に出す文にする。verb は「投稿」「コメント」など */
export function errorMessage(err: unknown, verb: string): string {
  switch (errorCode(err)) {
    case "banned":
      return `このアカウントは${verb}できません`;
    case "image_too_large":
      return "画像が大きすぎます。もう一度選び直してください";
    case "unsupported_image":
      return "この画像は使えません。JPEG・PNG・WebP などを選んでください";
    case "rate_limited":
      return `短い時間に${verb}しすぎています。1分ほど待ってからお試しください`;
    default:
      return `${verb}に失敗しました。時間をおいて再度お試しください`;
  }
}
