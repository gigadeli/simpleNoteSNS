import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { posts } from "../db/schema";

/** 削除されていない投稿が存在するか */
export async function postExists(db: Db, postId: string): Promise<boolean> {
  const row = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.id, postId), isNull(posts.deletedAt)))
    .get();
  return row !== undefined;
}
