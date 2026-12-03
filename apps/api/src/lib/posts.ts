/**
 * 投稿・コメントまわりで、一般ユーザーの API と管理者の API の両方が使う処理。
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { comments, postImages, posts } from "../db/schema";

/** 削除されていない投稿が存在するか */
export async function postExists(db: Db, postId: string): Promise<boolean> {
  const row = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.id, postId), isNull(posts.deletedAt)))
    .get();
  return row !== undefined;
}

/** posts.comment_count を、削除されていないコメントの数で更新する(UPDATE 文の中で数え直す) */
export function recountComments(db: Db, postId: string) {
  return db
    .update(posts)
    .set({
      commentCount: sql`(SELECT count(*) FROM ${comments} WHERE ${comments.postId} = ${postId} AND ${comments.deletedAt} IS NULL)`,
    })
    .where(eq(posts.id, postId))
    .returning({ commentCount: posts.commentCount });
}

/**
 * 投稿の画像を R2 から消す。
 * 利用者を待たせないよう、レスポンスを返した後に waitUntil で行う。
 * (容量の節約と、消したはずの画像が URL で見られ続けないようにするため)
 */
export async function deletePostImagesLater(
  db: Db,
  bucket: R2Bucket,
  ctx: { waitUntil(promise: Promise<unknown>): void },
  postId: string,
): Promise<void> {
  const keys = await db
    .select({ key: postImages.r2Key })
    .from(postImages)
    .where(eq(postImages.postId, postId));
  if (keys.length > 0) {
    ctx.waitUntil(bucket.delete(keys.map((k) => k.key)));
  }
}
