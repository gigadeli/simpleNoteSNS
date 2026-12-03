/**
 * D1 から Drizzle のクライアントを作る。
 *
 * Workers では「リクエストごとに env が渡される」ので、
 * DB 接続もグローバルに作り置きせず、リクエストごとに作る(作成コストはほぼゼロ)。
 */
import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof createDb>;
