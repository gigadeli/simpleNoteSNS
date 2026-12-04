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
  /**
   * 管理者に確認してほしい理由(フェーズ7)。null なら問題なし。
   * 例: "auto_ban:device:Ringo1247"(自動 BAN)、"suspect:fp:Ringo1247"(要確認)
   */
  flagReason: text("flag_reason"),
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
  (t) => [
    primaryKey({ columns: [t.postId, t.userId, t.emoji] }),
    // ユーザー詳細で「付けたリアクションの数」を数えるため(主キーは post_id が先頭で使えない)
    index("idx_reactions_user").on(t.userId),
  ],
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
  (t) => [
    index("idx_comments_post").on(t.postId, t.id),
    // ユーザー詳細で「書いたコメントの数」を数えるため
    index("idx_comments_user").on(t.userId),
  ],
);

/** 管理者の操作ログ */
export const adminLogs = sqliteTable("admin_logs", {
  id: text("id").primaryKey(),
  adminEmail: text("admin_email").notNull(), // Cloudflare Access の JWT から取る
  action: text("action").notNull(), // delete_post | ban_user | ...
  targetId: text("target_id").notNull(),
  createdAt: timestampMs("created_at").notNull(),
});

/**
 * 利用者の痕跡(フェーズ7)。BAN した人が別のアカウントを作り直したときに見分けるための情報。
 *
 * 1行 = 「あるユーザーが、ある環境(IP・端末・ブラウザ)から来た」こと。
 * 同じ環境から何度来ても行は増やさず、last_seen_at と hits を更新する(UNIQUE + UPSERT)。
 *
 * IP アドレスはそのまま保存しない:
 *   - ip_hash     : HMAC-SHA256(秘密鍵, IP)。同じ IP かどうかだけ分かる
 *   - ip_net_hash : HMAC-SHA256(秘密鍵, IPv4 の /24 または IPv6 の /48)。近いネットワークか分かる
 *   - ip_masked   : 画面表示用に末尾を伏せたもの(203.0.113.* など)
 */
export const userTraces = sqliteTable(
  "user_traces",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    /** 下の識別子をまとめたハッシュ。(user_id, trace_key) で1行にまとめる */
    traceKey: text("trace_key").notNull(),
    ipHash: text("ip_hash").notNull(),
    ipNetHash: text("ip_net_hash").notNull(),
    ipMasked: text("ip_masked").notNull(),
    country: text("country"), // Cloudflare が判定した国(JP など)
    asn: integer("asn"), // 接続元のネットワークの番号(プロバイダーごとに決まっている)
    asOrg: text("as_org"), // その組織名(例: NTT Communications)
    userAgent: text("user_agent").notNull(),
    acceptLanguage: text("accept_language"),
    /** ブラウザの localStorage に保存した、端末ごとのランダムな ID */
    deviceId: text("device_id"),
    /** ブラウザの環境(画面サイズ・タイムゾーン・GPU など)から作ったハッシュ */
    fpHash: text("fp_hash"),
    /** fpHash の元になった情報(管理画面での確認用) */
    client: text("client", { mode: "json" }).$type<Record<string, unknown>>(),
    firstSeenAt: timestampMs("first_seen_at").notNull(),
    lastSeenAt: timestampMs("last_seen_at").notNull(),
    hits: integer("hits").notNull().default(1),
  },
  (t) => [
    unique("uq_user_traces_key").on(t.userId, t.traceKey),
    index("idx_user_traces_ip").on(t.ipHash),
    index("idx_user_traces_net").on(t.ipNetHash),
    index("idx_user_traces_device").on(t.deviceId),
    index("idx_user_traces_fp").on(t.fpHash),
    index("idx_user_traces_last_seen").on(t.lastSeenAt),
  ],
);

/**
 * BAN の目印(フェーズ7)。BAN したユーザーの痕跡から作る。
 * 新しいリクエストの痕跡がこれに一致したら、自動で BAN するか、要確認の印を付ける。
 */
export const banSignals = sqliteTable(
  "ban_signals",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["device", "ip", "fp", "ip_net"] }).notNull(),
    value: text("value").notNull(),
    /** どのユーザーの BAN から作られたか。BAN を解除したら一緒に消す */
    sourceUserId: text("source_user_id")
      .notNull()
      .references(() => users.id),
    createdBy: text("created_by").notNull(),
    createdAt: timestampMs("created_at").notNull(),
    /** 期限(IP は別の人に割り当て直されるので期限を付ける)。null なら無期限 */
    expiresAt: timestampMs("expires_at"),
  },
  (t) => [
    unique("uq_ban_signals").on(t.kind, t.value, t.sourceUserId),
    index("idx_ban_signals_source").on(t.sourceUserId),
  ],
);
