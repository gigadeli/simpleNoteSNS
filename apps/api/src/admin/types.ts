/**
 * 管理者用 Worker の型。
 *
 * バインディング(D1・R2)は一般用 Worker と同じものを使う(同じ DB と画像を見る)。
 * それに加えて、Cloudflare Access の JWT を検証するための設定を持つ。
 *
 * `wrangler types` は一般用の wrangler.jsonc から Env を作るので、
 * 管理者用の設定値はここで手で型を足している。
 */
import type { Db } from "../db/client";
import type { Bindings } from "../types";

export type AdminBindings = Bindings & {
  /** Access のチームドメイン(例: https://myteam.cloudflareaccess.com)。JWT の iss と一致する */
  ACCESS_TEAM_DOMAIN?: string;
  /** Access アプリケーションの AUD タグ。JWT の aud に含まれる */
  ACCESS_AUD?: string;
  /**
   * ローカル開発専用。設定されていて、かつ localhost からのアクセスなら、
   * JWT の検証を省略してこのメールアドレスの管理者として扱う。
   * .dev.vars(Git に入れない)にだけ書く。本番には設定しない。
   */
  ADMIN_DEV_EMAIL?: string;
};

export type AdminEnv = {
  Bindings: AdminBindings;
  Variables: {
    db: Db;
    /** requireAdmin が入れる、操作している管理者のメールアドレス */
    adminEmail: string;
  };
};
