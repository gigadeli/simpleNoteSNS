# simpleNoteSNS 設計書 v0.1

短文（最大200文字）＋画像2枚までを投稿できる匿名SNS。Cloudflare の無料枠だけで運用する。

---

## 1. 要件まとめ

| #   | 要件                             | 設計上の扱い                                                                      |
| --- | -------------------------------- | --------------------------------------------------------------------------------- |
| 1   | 本文は最大200文字                | 書記素（絵文字1つ＝1文字）で数える。`Intl.Segmenter` をフロント・API の両方で使う |
| 2   | 画像は2枚まで                    | ブラウザ側でWebPに圧縮してからアップロード。R2に保存                              |
| 3   | リアクション                     | 決められた絵文字（6種類程度）から選ぶ。1ユーザーは1つの投稿に同じ絵文字を1回まで  |
| 4   | 投稿は縦に流れる                 | 新しい順のタイムライン。カーソル方式で無限スクロール                              |
| 5   | コメント                         | 投稿ごとに付けられる。本文200文字まで、画像なし                                   |
| 6   | 初回アクセスでユーザーを自動作成 | 名前は「単語＋数字」（例: `Tanuki4821`）。DBのUNIQUE制約で重複を防ぐ              |
| 7   | セッション                       | **HttpOnly Cookie**にトークンを保存（推奨）。表示用の名前だけ localStorage に置く |
| 8   | 画面は3つ                        | 投稿一覧 / 投稿 / 管理                                                            |

---

## 2. 技術スタック（2026年時点）

### 指定された技術

| 領域     | 技術                                   | 補足                                              |
| -------- | -------------------------------------- | ------------------------------------------------- |
| フロント | **Next.js 16 / React 19 / TypeScript** | App Router。後述の理由で **Static Export** にする |
| API      | **Hono**                               | Cloudflare Workers で動かす                       |
| DB       | **Cloudflare D1**（SQLite）            | 無料で使えるSQLデータベース                       |

### 追加で提案する技術

| 領域           | 技術                                                     | 理由                                                                      |
| -------------- | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| ORM            | **Drizzle ORM** + drizzle-kit                            | D1に対応、型安全、軽量。マイグレーションも作れる。Workersではほぼ定番     |
| バリデーション | **Zod v4** + `@hono/zod-validator`                       | フロントとAPIで同じスキーマを使い回せる                                   |
| API型共有      | **Hono RPC (`hc`)**                                      | OpenAPIやコード生成なしで、フロントからAPIを型付きで呼べる                |
| データ取得     | **TanStack Query v5**                                    | `useInfiniteQuery` で無限スクロール、楽観的更新でリアクションを即座に反映 |
| UI             | **Tailwind CSS v4** + **shadcn/ui**                      | 2026年の定番。必要なコンポーネントだけ取り込める                          |
| 画像保存       | **Cloudflare R2**                                        | 10GBまで無料、転送量は無料                                                |
| Bot対策        | **Cloudflare Turnstile**                                 | 無料のCAPTCHA。ユーザー作成時と投稿時に確認する                           |
| 管理者認証     | **Cloudflare Access**（Zero Trust Free：50ユーザーまで） | 管理用の Worker を丸ごと保護し、自前のログイン処理なしで守れる（フェーズ6で変更：3.3） |
| レート制限     | Workers Rate Limiting binding                            | 連続投稿・スパムを防ぐ                                                    |
| ID             | **ULID**                                                 | 時刻順に並ぶのでカーソルページングに使える                                |
| モノレポ       | **pnpm workspaces**                                      | web / api / shared の3パッケージ                                          |
| Lint/Format    | **Biome**                                                | ESLint+Prettierより速く、設定がほぼ不要                                   |
| テスト         | **Vitest** + `@cloudflare/vitest-pool-workers`           | D1/R2込みでWorkersの実環境に近い形でテストできる                          |
| 開発環境       | **Wrangler**                                             | `wrangler dev` でD1/R2をローカルで再現できる                              |

---

## 3. アーキテクチャ

### 3.1 推奨構成：Worker 1つ＋Static Assets

```mermaid
flowchart LR
  B[ブラウザ] -->|/ , /post , /admin<br>静的HTML/JS| SA[Workers Static Assets<br>Next.js static export]
  B -->|/api/*| W[Hono Worker]
  B -->|/img/*| W
  W --> D1[(D1)]
  W --> R2[(R2 画像)]
  W -->|検証| T[Turnstile]
  B -->|/admin , /api/admin/*| AW[管理用 Worker]
  AW --> D1
  AW --> R2
  CA[Cloudflare Access] -.->|Worker 全体を保護| AW
```

- Next.js を `output: "export"` で静的ファイルとしてビルドし、Hono の Worker に **Static Assets** として同梱する。
- `wrangler.jsonc` の `assets.run_worker_first: ["/api/*", "/img/*"]` で、API と画像のリクエストだけ Worker を通す。
- 管理画面は**別の Worker**（`simple-note-sns-admin`）で配信する（3.3）。

**この構成にする理由**

1. **無料枠が長持ちする**: Static Assets へのリクエストは無料・無制限で、Worker のリクエスト数（1日10万件）に数えられない。数えられるのは API 呼び出しだけになる。
2. **CPU時間の制限（無料プランは1リクエスト10ms）に収まる**: Next.js の SSR を Worker で動かすと10msを超えやすい。静的配信にすればこの心配がない。
3. **同じオリジンになる**: `*.workers.dev` はPublic Suffix Listに入っているため、フロントとAPIを別々の Worker にするとサードパーティCookie扱いになり、ブロックされる。同じ Worker にまとめれば CORS も Cookie の問題も起きない。
4. **デプロイが1回で済む**。

**この構成の弱点**

- SSR がないため、投稿ごとのOGP（SNSでシェアしたときのプレビュー）は出せない。
  → 後から Hono で `/p/:id` に meta タグだけ入れたHTMLを返せば対応できる。
- 動的ルート（`/posts/[id]`）は static export と相性が悪いので使わない。コメントは一覧の中で開閉する形にする（下記の画面設計を参照）。

### 3.2 代替構成（参考）

| 構成                                                                                                | 長所                             | 短所                                                                              |
| --------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------- |
| **A. 推奨**（上記）                                                                                 | 無料枠に最も余裕がある。シンプル | SSRなし                                                                           |
| B. Next.js を OpenNext（`@opennextjs/cloudflare`）で動かし、`app/api/[[...route]]` に Hono を載せる | SSR/OGPが使える                  | 無料プランの3MBサイズ制限とCPU 10msが厳しい。ページ表示もリクエスト数に数えられる |
| C. Next.js をやめて Vite + React + TanStack Router にする                                           | 最軽量                           | Next.jsを使うという希望に合わない                                                 |

**決定事項：A（SSRなし・static export）で進める。** SSR 構成（B）は、無料プランの CPU 10ms と Worker サイズ 3MB の制限に引っかかる心配があり、ページ表示もリクエスト数に数えられるため見送った。

将来ドメインを買って Workers Paid（月5ドル）に移るなら、B に移行しやすいようにフロントは `fetch` を TanStack Query に閉じ込めておく。B に移る場合は「Next.js（OpenNext）の Worker と Hono の Worker を Service Binding でつなぐ構成」にし、`/` と `/p/[id]` だけ SSR にする。

### 3.3 管理画面は別の Worker にする（フェーズ6で決定）

| | 公開用 Worker `simple-note-sns` | 管理用 Worker `simple-note-sns-admin` |
|---|---|---|
| エントリ | `src/index.ts` | `src/admin/index.ts` |
| 設定 | `wrangler.jsonc` | `wrangler.admin.jsonc` |
| 静的ファイル | `apps/web/out`（同じもの） | `apps/web/out`（同じもの） |
| D1 / R2 | 同じデータベース・バケット | 同じデータベース・バケット |
| `/admin`、`/api/admin/*` | 404 | 管理画面・管理 API |
| Access | なし | **Worker 全体を保護** |

- Access を Worker 単位でかけると、管理用の URL には Access のログインを通らないと**一切**届かない。パスの書き間違いで穴が空く心配がない。
- 同じコード（`imagesRoute` など）と同じ D1・R2 を共有するので、作る手間はほとんど増えない。

---

## 4. 無料枠の制約と対策

> 数値は2026年12月時点の想定。実装前に Cloudflare の料金ページで確認すること。

| リソース           | 無料枠                                  | 対策                                                                                                                                  |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Workers リクエスト | 10万件/日                               | 静的ファイルは Static Assets で配信。画像には `Cache-Control: public, max-age=31536000, immutable` を付けてブラウザにキャッシュさせる |
| Workers CPU        | 10ms/リクエスト                         | 画像の圧縮・リサイズは**ブラウザ側**で行う。Worker では検証して保存するだけ                                                           |
| D1 読み取り        | 500万行/日                              | リアクション数・コメント数を投稿テーブルに集計して持つ（非正規化）。一覧表示で集計クエリを走らせない                                  |
| D1 書き込み        | 10万行/日                               | 書き込みは `db.batch()` にまとめる                                                                                                    |
| D1 容量            | 5GB                                     | 本文は最大200文字なので十分                                                                                                           |
| R2 容量            | 10GB/月                                 | 画像を1枚あたり最大1600px・WebP・約500KB以下にする → 約2万枚                                                                          |
| R2 操作            | 書き込み100万回/月、読み取り1000万回/月 | ブラウザキャッシュで読み取りを減らす                                                                                                  |

> R2 の `r2.dev` 公開URLは開発用でレート制限があるため、本番では Worker の `/img/:key` から配信する。

### R2 の有効化と請求を防ぐ対策（決定事項：画像は R2 に保存）

- R2 を使うには、無料枠の範囲内でも**支払い方法の登録が必要**（ダッシュボード → R2 Object Storage → プランの有効化）。
- 無料枠を超えると自動で請求され、上限で止める機能はない。そのため次の対策をとる：
  1. **使用量の通知**：Billing → Notifications で、使用量に応じた通知を設定する（R2 の容量と操作回数）。
  2. **アップロードを抑える**：画像はブラウザで約500KB以下に圧縮する。Worker 側で1枚1MBを上限にする。投稿にはレート制限と Turnstile をかける。
  3. **読み取りを抑える**：`/img/*` に immutable の `Cache-Control` を付けてブラウザにキャッシュさせる。ETag による 304 応答にも対応する。（Worker 内の Cache API は、公式ドキュメントでは「独自ドメインで動作する」とだけ書かれていて、`*.workers.dev` での動作ははっきり書かれていない。また Access で保護した Worker では使えない。そのため今は使わず、独自ドメインに移ったら改めて検討する）
  4. **バケットは非公開にする**：`r2.dev` の公開アクセスは有効にしない。配信は Worker 経由だけにする。
  5. **削除した投稿の画像は R2 からも消す**：管理者による削除・本人による削除のどちらでも消す。

---

## 5. データモデル（D1 / SQLite）

```sql
-- ユーザー（匿名）
CREATE TABLE users (
  id           TEXT PRIMARY KEY,              -- ULID
  name         TEXT NOT NULL UNIQUE,          -- 例: Tanuki4821
  status       TEXT NOT NULL DEFAULT 'active',-- active | banned
  created_at   INTEGER NOT NULL,              -- unix ms
  last_seen_at INTEGER NOT NULL
);

-- セッション（トークンそのものは保存せず、SHA-256ハッシュだけ持つ）
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- 投稿
CREATE TABLE posts (
  id             TEXT PRIMARY KEY,            -- ULID（時刻順に並ぶ）
  user_id        TEXT NOT NULL REFERENCES users(id),
  body           TEXT NOT NULL,               -- 200書記素まで
  comment_count  INTEGER NOT NULL DEFAULT 0,  -- 集計済みの値
  reaction_counts TEXT NOT NULL DEFAULT '{}', -- 集計済みの値 {"👍":3,"😂":1}
  created_at     INTEGER NOT NULL,
  deleted_at     INTEGER                      -- 論理削除
);
CREATE INDEX idx_posts_timeline ON posts(deleted_at, id DESC);
CREATE INDEX idx_posts_user ON posts(user_id, id DESC);

-- 投稿画像（1投稿あたり最大2枚）
CREATE TABLE post_images (
  id        TEXT PRIMARY KEY,
  post_id   TEXT NOT NULL REFERENCES posts(id),
  r2_key    TEXT NOT NULL,                    -- posts/{postId}/{imageId}.webp
  width     INTEGER NOT NULL,
  height    INTEGER NOT NULL,
  position  INTEGER NOT NULL CHECK (position IN (0, 1)),
  UNIQUE (post_id, position)
);

-- リアクション
CREATE TABLE reactions (
  post_id    TEXT NOT NULL REFERENCES posts(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  emoji      TEXT NOT NULL,                   -- 使える絵文字はアプリ側で固定
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id, emoji)
);

-- コメント
CREATE TABLE comments (
  id         TEXT PRIMARY KEY,
  post_id    TEXT NOT NULL REFERENCES posts(id),
  user_id    TEXT NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_comments_post ON comments(post_id, id);

-- 管理操作の記録
CREATE TABLE admin_logs (
  id          TEXT PRIMARY KEY,
  admin_email TEXT NOT NULL,                  -- Cloudflare Access のJWTから取得
  action      TEXT NOT NULL,                  -- delete_post | ban_user | ...
  target_id   TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

-- 利用者の痕跡（フェーズ7）。BAN した人の作り直しを見分けるため。
-- 同じ環境なら1行にまとめ、last_seen_at と hits を更新する。最長90日で削除（BAN 中の人の分は残す）
CREATE TABLE user_traces (
  id, user_id, trace_key,                     -- (user_id, trace_key) で UNIQUE
  ip_hash, ip_net_hash, ip_masked,            -- IP は HMAC-SHA256 で保存。表示用は末尾を伏せる
  country, asn, as_org,                       -- request.cf から
  user_agent, accept_language,
  device_id,                                  -- localStorage のランダムな UUID
  fp_hash, client,                            -- ブラウザ指紋のハッシュと、その元の情報（JSON）
  first_seen_at, last_seen_at, hits
);

-- BAN の目印（フェーズ7）。BAN したユーザーの痕跡から作る
CREATE TABLE ban_signals (
  id, kind,                                   -- device | ip | fp | ip_net
  value, source_user_id, created_by, created_at,
  expires_at                                  -- ip / ip_net は7日、fp は180日、device は無期限
);
-- users に flag_reason を追加（"auto_ban:device:Ringo1247"、"suspect:fp:Ringo1247" など）
```

**集計値（非正規化）の更新**: リアクションの追加・削除、コメントの追加・削除のたびに、`posts.reaction_counts` / `comment_count` の更新を同じ `db.batch()` に入れる（D1 の batch はトランザクションとして実行される）。

---

## 6. API 設計（Hono）

ベースパスは `/api`。リクエストとレスポンスの型は Zod スキーマで定義し、`packages/shared` に置く。

### 一般ユーザー向け

| メソッド | パス                              | 内容                                                                                |
| -------- | --------------------------------- | ----------------------------------------------------------------------------------- |
| POST     | `/api/session`                    | セッションがなければユーザーを作り、Cookie を発行する（Turnstile のトークンが必要） |
| GET      | `/api/me`                         | 自分の情報                                                                          |
| GET      | `/api/posts?cursor=&limit=20`     | タイムライン（新しい順）。`nextCursor` を返す                                       |
| POST     | `/api/posts`                      | 投稿する（multipart：`body`、`images[]` を最大2枚、Turnstile トークン）             |
| DELETE   | `/api/posts/:id`                  | 自分の投稿を削除                                                                    |
| PUT      | `/api/posts/:id/reactions/:emoji` | リアクションを付ける（何度送っても結果は同じ）                                      |
| DELETE   | `/api/posts/:id/reactions/:emoji` | リアクションを外す                                                                  |
| GET      | `/api/posts/:id/comments?cursor=` | コメント一覧（古い順）                                                              |
| POST     | `/api/posts/:id/comments`         | コメントする                                                                        |
| DELETE   | `/api/comments/:id`               | 自分のコメントを削除                                                                |
| GET      | `/img/:key`                       | R2 から画像を配信（immutable キャッシュ）                                           |

### 管理者向け（管理用 Worker。Worker 全体を Cloudflare Access で保護）

| メソッド | パス                                  | 内容                               |
| -------- | ------------------------------------- | ---------------------------------- |
| GET      | `/api/admin/stats`                    | ユーザー数、投稿数、今日の投稿数   |
| GET      | `/api/admin/users?q=&cursor=`         | ユーザーの検索・一覧               |
| PATCH    | `/api/admin/users/:id`                | BAN / BAN解除                      |
| GET      | `/api/admin/posts?q=&userId=&cursor=` | 投稿の検索・一覧（削除済みを含む） |
| DELETE   | `/api/admin/posts/:id`                | 投稿を削除（R2の画像も削除）       |
| DELETE   | `/api/admin/comments/:id`             | コメントを削除                     |
| GET      | `/api/admin/posts/:id/comments`       | 投稿のコメント一覧（削除済みを含む） |
| GET      | `/api/admin/logs?cursor=`             | 操作ログ                           |

### ミドルウェアの順番

```
secureHeaders → logger → session（Cookie → user を context に入れる）
  → csrf（/api/*）
書き込み系: requireUser → rateLimit → Turnstile（ユーザー作成・投稿） → traceUser（痕跡の記録と BAN の照合） → requireActiveUser → 入力チェック → ルート
管理用 Worker の /api/admin/* : requireAdmin（Cf-Access-Jwt-Assertion ヘッダーを検証） → ルート
```

### タイムラインのレスポンス例

```json
{
  "items": [
    {
      "id": "01JF...",
      "body": "こんにちは",
      "author": { "id": "01JE...", "name": "Tanuki4821" },
      "images": [{ "url": "/img/posts/01JF.../01JG....webp", "width": 1200, "height": 900 }],
      "reactionCounts": { "👍": 3, "😂": 1 },
      "myReactions": ["👍"],
      "commentCount": 2,
      "createdAt": 1764720000000
    }
  ],
  "nextCursor": "01JE..."
}
```

`myReactions` は、取得した投稿IDに対して `SELECT ... FROM reactions WHERE user_id=? AND post_id IN (...)` を1回だけ実行して求める。

---

## 7. 主な処理の流れ

### 7.1 初回アクセスとユーザー作成

```mermaid
sequenceDiagram
  participant B as ブラウザ
  participant W as Worker
  participant D as D1
  B->>W: GET /api/me
  W-->>B: 401（Cookieなし）
  B->>B: Turnstile（ほとんどの場合は画面に出ない）
  B->>W: POST /api/session（X-Turnstile-Token ヘッダー）
  W->>W: Turnstile を検証
  W->>W: 名前を生成（単語リスト × 0000〜9999）
  W->>D: INSERT users（UNIQUE違反なら最大5回作り直す）
  W->>D: INSERT sessions(sha256(token))
  W-->>B: Set-Cookie: sid=token; HttpOnly; Secure; SameSite=Lax; Max-Age=1年
  B->>B: localStorage に名前を保存（表示用キャッシュ）
```

- **名前の作り方**: 動物や食べ物などの単語を約300語用意 × 4桁の数字 → 約300万通り。重複したら作り直す。
- **Cookie をすすめる理由**: localStorage に置いたトークンは XSS で盗まれる。HttpOnly Cookie なら JavaScript から読めない。
- **注意**: Cookie を消すと別のユーザーになり、元に戻せない。必要になったら「引き継ぎコード」機能を後から追加する（スコープ外）。

### 7.2 投稿（画像あり）

1. ブラウザで画像を選ぶ → Canvas / `createImageBitmap` で長辺1600pxに縮小し、WebP（quality 0.8）に変換する。
2. `FormData` で `POST /api/posts` に送る。
3. Worker 側で次を確認する：
   - 本文が1〜200書記素であること（空白だけはNG。画像だけの投稿は認める）
   - 画像が2枚以下で、1枚あたり1MB以下であること
   - ファイル先頭のバイト列（マジックバイト）が WebP / JPEG / PNG であること
4. `R2.put(posts/{postId}/{imageId}.webp)` → D1 に `posts` と `post_images` を batch で INSERT する。
5. D1 への書き込みが失敗したら、R2 に置いた画像を削除する。

### 7.3 リアクション

- フロントでは楽観的更新（押した瞬間に数を増やし、失敗したら元に戻す）。
- API は `INSERT OR IGNORE` で、実際に行が増えたときだけ `reaction_counts` を +1 する。
- 使える絵文字：`👍 ❤️ 😂 😮 😢 🎉`（`packages/shared` で定数にする）

---

## 8. 画面設計

### 8.1 投稿一覧 `/`

```
┌───────────────────────────────┐
│ simpleNote        Tanuki4821  │  ← ヘッダー（自分の名前）
├───────────────────────────────┤
│ [ いまなにしてる？…        ]  │  ← タップで投稿画面へ（または下部の＋ボタン）
├───────────────────────────────┤
│ Kitsune0042 · 3分前           │
│ 今日は雨。                    │
│ [画像][画像]                  │
│ 👍3 😂1  [+]      💬2         │  ← 💬でコメント欄を開閉
│   └ Tanuki4821: いいね        │
│   └ [コメントを書く… ]        │
├───────────────────────────────┤
│ …（無限スクロール）           │
└───────────────────────────────┘
```

- `useInfiniteQuery` と IntersectionObserver で、下までスクロールしたら次を読み込む。
- 新しい投稿の通知は、タブに戻ったときに再取得して「新着 n 件」を表示する（WebSocket は使わず無料枠を節約）。
- 画像をタップすると拡大表示する。

### 8.2 投稿画面 `/post`

- テキストエリアと残り文字数のカウンター（200から減っていき、0未満で赤くなり投稿ボタンが押せなくなる）。
- 画像を2枚まで選べる。プレビューと削除ボタン付き。
- 投稿したら `/` に戻り、一覧の先頭に表示する（キャッシュを更新）。

### 8.3 管理画面 `/admin`

- Cloudflare Access のログイン（メールのワンタイムコードや GitHub など）を通った人だけが開ける。
- タブ：**ダッシュボード** / **投稿** / **ユーザー** / **操作ログ**
  - 投稿：本文で検索、ユーザーで絞り込み、削除
  - ユーザー：名前で検索、投稿数の表示、BAN / BAN解除、そのユーザーの投稿一覧
- 管理画面は、公開用とは別の Worker（`simple-note-sns-admin`）で配信し、**その Worker 全体を Access で保護する**。公開用の Worker では `/admin` と `/api/admin/*` は 404 を返す。
  - 当初はパス（`/admin*`）単位で Access をかける予定だったが、パス単位の設定はゾーン（独自ドメイン）が前提で、`*.workers.dev` では使えるか確認できなかったため変更した（フェーズ6）。
  - Worker 側でも JWT を検証する（`aud`、`iss`、署名）。設定がないときは 503 を返す（fail closed）。

---

## 9. セキュリティ

| 脅威               | 対策                                                                                                            |
| ------------------ | --------------------------------------------------------------------------------------------------------------- |
| XSS                | React の自動エスケープに任せる。`dangerouslySetInnerHTML` は使わない。CSP ヘッダーを付ける                      |
| CSRF               | Cookie を `SameSite=Lax` にする。書き込み系APIでは `Origin` ヘッダーを確認する（Hono の `csrf()` ミドルウェア） |
| スパム・Bot        | Turnstile（ユーザー作成時と投稿時）、IP＋ユーザー単位のレート制限（例：1分に5投稿、10コメント）                 |
| 大量のユーザー作成 | `/api/session` に IP 単位のレート制限をかける                                                                   |
| 不正な画像         | サイズの上限、マジックバイトの確認、`Content-Type` を固定して配信、`X-Content-Type-Options: nosniff`            |
| 管理画面への侵入   | Cloudflare Access に加え、Worker 側でも JWT を検証する（`aud` と署名鍵を確認）                                  |
| BAN逃れ            | 完全には防げない（匿名サービスのため）。レート制限と Turnstile で手間を増やし、さらに痕跡（IP・端末 ID・ブラウザ指紋）を記録して、BAN した人の作り直しを見分ける（9.1） |

### 9.1 BAN 逃れの見分け方（フェーズ7）

- 書き込み（ユーザー作成・投稿・コメント）のたびに、IP（HMAC で保存）・端末 ID（localStorage）・ブラウザ指紋を `user_traces` に記録する。
- 管理者が BAN するときに、そのユーザーの痕跡から「目印」（`ban_signals`）を作れる。
- 以降の書き込みが目印に一致したら：

| 目印 | 扱い |
| ---- | ---- |
| 端末 ID | 自動で BAN |
| IP（7日） | 目印より後に作られたアカウントは自動で BAN、前からいる人は要確認 |
| 指紋（180日） | 要確認の印だけ（同じ機種の別人がありうる） |
| IP の範囲（7日） | 要確認の印だけ |

- 管理画面で、痕跡と「痕跡が重なる別のアカウント」を一覧できる。IP アドレスでも検索できる。
- 記録していることは画面の下に表示している。痕跡は最長90日で消す（Cron Triggers）。

---

## 10. ディレクトリ構成

```
simpleNoteSNS/
├─ apps/
│  ├─ web/                    # Next.js（static export）
│  │  ├─ app/
│  │  │  ├─ (public)/         # 公開画面（ルートグループ。URL には出ない）
│  │  │  │  ├─ page.tsx       # 投稿一覧
│  │  │  │  └─ post/page.tsx  # 投稿画面
│  │  │  └─ admin/page.tsx    # 管理画面（管理用 Worker から配信）
│  │  ├─ components/
│  │  ├─ lib/api.ts           # hc<AppType>() クライアント
│  │  └─ next.config.ts       # output: "export"
│  └─ api/                    # Hono Worker（Static Assets を同梱）
│     ├─ src/
│     │  ├─ index.ts          # 公開用 Worker
│     │  ├─ admin/            # 管理用 Worker（index.ts, access.ts, routes/）
│     │  ├─ routes/{session,posts,comments,reactions,images}.ts
│     │  ├─ middleware/{session,rate-limit,turnstile,trace}.ts
│     │  ├─ db/schema.ts      # Drizzle のスキーマ
│     │  └─ lib/{names,id,trace,ban-signals,cleanup,...}.ts
│     ├─ migrations/          # drizzle-kit で生成
│     ├─ wrangler.jsonc       # D1 / R2 / assets(../web/out) / ratelimits / crons / secrets
│     └─ wrangler.admin.jsonc # 管理用 Worker（同じ D1 / R2 / assets）
├─ packages/
│  └─ shared/                 # Zod スキーマ、定数（絵文字、最大文字数）
├─ docs/design.md
├─ biome.json
└─ pnpm-workspace.yaml
```

---

## 11. 実装の進め方

| フェーズ | 内容                                                                         |
| -------- | ---------------------------------------------------------------------------- |
| 1        | モノレポを作る。Hono＋D1＋Drizzle、マイグレーション、`wrangler dev` で動かす |
| 2        | セッションとユーザーの自動作成（名前生成、Cookie）                           |
| 3        | 投稿（テキストのみ）とタイムライン（無限スクロール）                         |
| 4        | 画像（ブラウザでの圧縮、R2、配信）                                           |
| 5        | リアクションとコメント                                                       |
| 6        | 管理画面と Cloudflare Access                                                 |
| 7        | Turnstile、レート制限、CSP、デプロイ                                         |

---

## 12. 決めておきたいこと（未決事項）

1. 投稿の**編集**を許可するか（現時点の案：編集不可、削除のみ）
2. リアクションに使う絵文字の種類（案：👍 ❤️ 😂 😮 😢 🎉）
3. 投稿の保存期間（無期限にするか、古い画像を自動で削除するか）
4. 名前に使う単語の種類（日本語のローマ字か英単語か。例：`Tanuki4821` / `Otter4821`）
5. 通報機能を付けるか（現時点ではスコープ外）
