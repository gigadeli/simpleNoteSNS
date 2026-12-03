/**
 * DB のテーブル定義(Drizzle ORM)。
 *
 * ここに書いた定義から、
 *   1. マイグレーション用の SQL(drizzle-kit generate)
 *   2. TypeScript の型(select / insert の結果の型)
 * の両方が作られる。「SQL と型がずれる」ことが起きない。
 *
 * 設計書: docs/design.md 5章
 */
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

/** 作成日時など。SQLite に日付型はないので unix ミリ秒の整数で持つ */
const timestampMs = (name: string) => integer(name, { mode: "timestamp_ms" });

/** ユーザー(匿名)。初回アクセス時に自動で作られる */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(), // ULID
  name: text("name").notNull().unique(), // 例: Tanuki4821
  status: text("status", { enum: ["active", "banned"] })
    .notNull()
    .default("active"),
  createdAt: timestampMs("created_at").notNull(),
  lastSeenAt: timestampMs("last_seen_at").notNull(),
});

/** セッション。Cookie のトークンそのものではなく SHA-256 ハッシュを保存する */
export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestampMs("created_at").notNull(),
    expiresAt: timestampMs("expires_at").notNull(),
  },
  (t) => [index("idx_sessions_user").on(t.userId)],
);

/** 投稿 */
export const posts = sqliteTable(
  "posts",
  {
    id: text("id").primaryKey(), // ULID。時刻順に並ぶのでカーソルに使える
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    // 以下2つは集計済みの値(非正規化)。一覧表示のたびに数え直さないため
    commentCount: integer("comment_count").notNull().default(0),
    reactionCounts: text("reaction_counts", { mode: "json" })
      .$type<Record<string, number>>()
      .notNull()
      .default(sql`'{}'`),
    createdAt: timestampMs("created_at").notNull(),
    deletedAt: timestampMs("deleted_at"), // null でなければ削除済み(論理削除)
  },
  (t) => [
    index("idx_posts_timeline").on(t.deletedAt, t.id),
    index("idx_posts_user").on(t.userId, t.id),
  ],
);

/** 投稿画像(1投稿あたり最大2枚) */
export const postImages = sqliteTable(
  "post_images",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => posts.id),
    r2Key: text("r2_key").notNull(), // posts/{postId}/{imageId}.webp
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    position: integer("position").notNull(), // 0 または 1
  },
  (t) => [unique("uq_post_images_position").on(t.postId, t.position)],
);

/** リアクション。同じ人が同じ投稿に同じ絵文字を付けられるのは1回まで(複合主キー) */
export const reactions = sqliteTable(
  "reactions",
  {
    postId: text("post_id")
      .notNull()
      .references(() => posts.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    emoji: text("emoji").notNull(),
    createdAt: timestampMs("created_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId, t.emoji] })],
);

/** コメント */
export const comments = sqliteTable(
  "comments",
  {
    id: text("id").primaryKey(),
    postId: text("post_id")
      .notNull()
      .references(() => posts.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    createdAt: timestampMs("created_at").notNull(),
    deletedAt: timestampMs("deleted_at"),
  },
  (t) => [index("idx_comments_post").on(t.postId, t.id)],
);

/** 管理者の操作ログ */
export const adminLogs = sqliteTable("admin_logs", {
  id: text("id").primaryKey(),
  adminEmail: text("admin_email").notNull(), // Cloudflare Access の JWT から取る
  action: text("action").notNull(), // delete_post | ban_user | ...
  targetId: text("target_id").notNull(),
  createdAt: timestampMs("created_at").notNull(),
});
