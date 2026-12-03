/**
 * Hono アプリ全体の型。
 * - Bindings: wrangler.jsonc で設定した D1 などのバインディング(c.env で使う)
 * - Variables: ミドルウェアがリクエストの途中で詰める値(c.get / c.set で使う)
 */
import type { Db } from "./db/client";
import type { users } from "./db/schema";

/** DB の users テーブルの1行(Drizzle がスキーマから型を作る) */
export type UserRow = typeof users.$inferSelect;

/**
 * Worker のバインディングと設定値。
 * Env は `wrangler types` が wrangler.jsonc から生成する
 * (D1・R2・レート制限、secrets.required に書いた Secret の名前)。
 */
export type Bindings = Env;

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    db: Db;
    /** session ミドルウェアが入れる。ログインしていなければ null */
    user: UserRow | null;
  };
};
