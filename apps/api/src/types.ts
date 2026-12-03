/**
 * Hono アプリ全体の型。
 * - Bindings: wrangler.jsonc で設定した D1 などのバインディング(c.env で使う)
 * - Variables: ミドルウェアがリクエストの途中で詰める値(c.get / c.set で使う)
 */
import type { Db } from "./db/client";

export type AppEnv = {
  Bindings: Env; // Env は `wrangler types` が wrangler.jsonc から生成する
  Variables: {
    db: Db;
  };
};
