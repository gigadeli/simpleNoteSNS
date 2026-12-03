# フェーズ1 解説：土台づくり（モノレポ + Hono + D1 + Drizzle + Next.js）

このフェーズのゴールは「ブラウザ → 静的ページ → Hono API → D1」が一本の線でつながることです。
機能はまだ何もありませんが、ここから先のフェーズはすべてこの土台の上に積み上げていきます。

完成したもの：`http://localhost:8787/` を開くと、ページが `/api/health` を呼び、DB のテーブルの件数を表示する。

---

## 1. 全体像

```
simpleNoteSNS/
├─ package.json            … ルート。全体をまとめて動かすスクリプト
├─ pnpm-workspace.yaml     … どのフォルダがパッケージか
├─ tsconfig.base.json      … TypeScript の共通設定
├─ biome.json              … Lint と Format の設定
├─ packages/shared/        … フロントと API で共有するコード（定数・Zod スキーマ）
├─ apps/api/               … Hono（Cloudflare Worker）
└─ apps/web/               … Next.js（static export）
```

リクエストの流れ：

```
ブラウザ ──▶ Cloudflare（wrangler dev）
              ├─ /api/*, /img/* ─▶ Hono（apps/api/src/index.ts）─▶ D1
              └─ それ以外       ─▶ apps/web/out/ の静的ファイル（Worker は動かない）
```

---

## 2. 作った順番と、それぞれの意味

### Step 1. モノレポの土台（ルート）

| ファイル | 役割 | ポイント |
|---------|------|---------|
| `pnpm-workspace.yaml` | `apps/*` と `packages/*` をパッケージとして扱う | `onlyBuiltDependencies`：pnpm 10 からは、依存パッケージの `postinstall` は既定で実行されない（サプライチェーン攻撃対策）。esbuild・workerd などネイティブバイナリが必要なものだけ許可している |
| `package.json` | `packageManager` で pnpm のバージョンを固定 | `pnpm --filter @app/api dev` のように、特定のパッケージだけでコマンドを実行できる |
| `tsconfig.base.json` | 全パッケージ共通の TS 設定 | `strict`、`noUncheckedIndexedAccess`（配列の `arr[0]` が `T \| undefined` になる）、`verbatimModuleSyntax`（型だけの import に `import type` を強制する） |
| `biome.json` | ESLint + Prettier の代わり | Rust 製で速く、設定ファイル1つで済む |

**TypeScript を 7 ではなく 6 にした理由**
2026年時点の `latest` は TypeScript 7（Go で書き直されたネイティブ版。非常に速い）。ただし 7 は従来の JavaScript API（`require("typescript")`）を提供しておらず、Next.js のビルド時の型チェックなどのツールがまだ追いついていない。そのため、エコシステムが対応するまで 6 系を使う。

### Step 2. 共有パッケージ `packages/shared`

- `package.json` の `"exports": { ".": "./src/index.ts" }`：**ビルドせずに TypeScript のソースを直接公開している**（Internal Package パターン）。使う側のビルドツール（wrangler の esbuild、Next.js）がトランスパイルしてくれるので、shared 側にビルド工程が要らない。Next.js 側では `transpilePackages: ["@app/shared"]` でこれを許可している。
- 使う側は `"@app/shared": "workspace:*"` で依存する。`workspace:*` は「npm から取らず、このモノレポ内のものを使う」という意味。
- `text.ts`：**「200文字」の数え方**。`"👍".length === 2` になってしまうので、`Intl.Segmenter` で書記素（人が見て1文字と感じる単位）を数える。テスト（`text.test.ts`）で挙動を確かめている。
- `schemas.ts`：Zod スキーマ。「データの形」と「入力チェック」を1か所に書き、`z.infer` で TS の型も取り出せる。

### Step 3. API `apps/api`（Hono + D1 + Drizzle）

#### 3-1. `wrangler.jsonc`：Worker の設定
- `d1_databases` の `binding: "DB"` → コードでは `c.env.DB` として使える。これを **バインディング** と呼ぶ。Workers では、DB の接続文字列やパスワードを使わず、設定ファイルで「この名前でこのリソースを渡す」と宣言する。
- `assets.directory: "../web/out"` → Next.js の書き出し結果を静的ファイルとして配信する。
- `assets.run_worker_first: ["/api/*", "/img/*"]` → この2つだけ Worker で処理する。それ以外は Worker を起動しないので、無料枠のリクエスト数を消費しない。
- `database_id` は仮の値。ローカル（`--local`）では `.wrangler/state/` 内の SQLite ファイルが使われるので、本物の ID は不要。デプロイ前に `wrangler d1 create` で発行して置き換える。

#### 3-2. `wrangler types`：型の自動生成
`pnpm --filter @app/api cf-typegen` を実行すると、`worker-configuration.d.ts` が生成される。中身は

- `Env` インターフェース（`DB: D1Database` など、wrangler.jsonc のバインディングから作られる）
- Workers ランタイムの型（`Request`、`D1Database` など。`compatibility_date` に合わせたもの）

以前は `@cloudflare/workers-types` パッケージを入れていたが、今は `wrangler types` で生成するのが推奨。**wrangler.jsonc を変えたら再実行する**。

#### 3-3. Drizzle：スキーマ → マイグレーション → 適用

```
src/db/schema.ts  ──(pnpm db:generate)──▶  migrations/0000_init.sql
                                              │
                    (pnpm db:migrate:local)   ▼
                                     ローカルの D1（.wrangler/state）
```

- **スキーマは TypeScript で書く**（`schema.ts`）。そこから SQL（マイグレーション）と TS の型の両方が作られるので、「DB の列名を変えたのにコードが古いまま」という食い違いが型エラーで分かる。
- **生成は drizzle-kit、適用は wrangler** という役割分担。wrangler は適用済みのマイグレーションを `d1_migrations` テーブルに記録するので、同じマイグレーションが2回適用されることはない。
- `migrations/meta/` は drizzle-kit が「前回のスキーマ」を覚えておくためのスナップショット。次に `db:generate` したとき、差分だけを SQL にするために使う。**消さずに Git に入れる**。
- 日時は `integer(..., { mode: "timestamp_ms" })`。SQLite には日付型がないので unix ミリ秒の整数で保存し、TS 側では `Date` として扱える。

#### 3-4. Hono：ミドルウェアとルート（`src/index.ts`）
- `new Hono<AppEnv>()` の `AppEnv` で、`c.env`（バインディング）と `c.get()/c.set()`（リクエストごとの変数）に型を付けている（`src/types.ts`）。
- ミドルウェアは `.use()` を書いた順に実行される。`await next()` の前が「行き」、後が「帰り」の処理。
  - `logger()`：アクセスログ
  - `secureHeaders()`：`X-Content-Type-Options: nosniff` などのセキュリティヘッダーを付ける
  - 自作ミドルウェア：Drizzle クライアントを作って `c.set("db", ...)`
- **DB クライアントをグローバル変数に作り置きしない理由**：Workers では `env` がリクエストのたびに渡される。グローバルに置くと、別のリクエストの状態を持ち越す原因になる。作成コストはほぼゼロなので、毎回作ってよい。
- `app.onError`：想定外のエラーの詳細はログにだけ出し、利用者には `internal_error` だけを返す（内部情報を漏らさない）。

#### 3-5. Hono RPC：API の型をフロントで使う
```ts
// API 側
const routes = app.basePath("/api").route("/health", healthRoute);
export type AppType = typeof routes;

// フロント側
const api = hc<AppType>("/");
const res = await api.api.health.$get();   // ← パスもレスポンスも型付き
```
- **メソッドチェーンでつなぐことが大事**。`app.get(...)` を別々の文で書くと、ルートの情報が型に積み上がらない。
- フロントは `import type` で型だけを使うので、API のコードがブラウザのバンドルに入ることはない。

### Step 4. フロント `apps/web`（Next.js static export）

- `next.config.ts`
  - **本番**：`output: "export"` → `next build` で `out/` に HTML/JS/CSS が書き出される。サーバーは不要。
  - **開発**：`rewrites` で `/api/*` を wrangler dev（:8787）に転送する。ブラウザからは同じオリジンに見えるので、本番と同じ条件（CORS なし、Cookie がそのまま使える）で開発できる。（static export では rewrites が使えないので、開発時だけ有効にしている）
- `app/page.tsx` は `"use client"`。static export なので、データ取得は「HTML を表示 → ブラウザで JS が `/api` を呼ぶ」という流れになる。
- `app/not-found.tsx` → `out/404.html` になり、wrangler.jsonc の `not_found_handling: "404-page"` で使われる。
- Tailwind CSS v4：`globals.css` に `@import "tailwindcss";` の1行と、PostCSS プラグイン1つだけ。`tailwind.config.js` はなくなった。

---

## 3. つまずいたところ（重要）

### Hono RPC の型をフロントで読むと、`Env` や `D1Database` が見つからない

```
apps/web typecheck: ../api/src/db/client.ts: Cannot find name 'D1Database'.
apps/web typecheck: ../api/src/types.ts: Cannot find name 'Env'.
```

**原因**：web が `@app/api` の **ソース（.ts）** を読むと、API 側のソースの型チェックも web の設定（DOM 用）で行われる。web の環境には Workers 専用のグローバル型（`Env`、`D1Database`）がないのでエラーになる。かといって web に Workers の型を足すと、`Request` や `Response` などの DOM の型とぶつかる。

**解決策**：API の型を **`.d.ts`（宣言ファイル）として書き出し**、web にはそれを読ませる。

- `apps/api/tsconfig.build.json`：`emitDeclarationOnly` で `dist/*.d.ts` だけを出力する
- `apps/api/package.json`：`"exports": { ".": { "types": "./dist/index.d.ts" } }`
- `.d.ts` の中のエラーは `skipLibCheck: true` で無視されるので、ぶつからない
- そのため、**web の型チェックやビルドの前に `pnpm --filter @app/api build:types` が必要**。ルートの `pnpm build` / `pnpm typecheck` / `pnpm dev:web` に組み込んである

（Hono 公式ドキュメントの「RPC をモノレポで使う場合は tsc で型を書き出す」という推奨と同じ方法）

---

## 4. 動かし方

初回だけ：

```powershell
pnpm install
```

```powershell
pnpm --filter @app/api db:migrate:local
```

**本番に近い形で動かす**（静的ファイルも Worker から配信する）。http://localhost:8787

```powershell
pnpm dev
```

**フロントを編集しながら動かす**（ホットリロードあり）。ターミナルを2つ使い、http://localhost:3000 を開く

```powershell
pnpm dev:api
```

```powershell
pnpm dev:web
```

その他：

| コマンド | 内容 |
|---------|------|
| `pnpm typecheck` | 全パッケージの型チェック |
| `pnpm test` | テスト（今は shared の文字数カウントのみ） |
| `pnpm check` / `pnpm format` | Biome で Lint / 自動整形 |
| `pnpm --filter @app/api db:generate --name xxx` | schema.ts の変更からマイグレーションを作る |
| `pnpm --filter @app/api cf-typegen` | wrangler.jsonc の変更後に型を作り直す |

---

## 5. 復習用の問い

1. `/` へのリクエストで Worker が起動しないのはなぜか。どの設定がそれを決めているか。
2. `workspace:*` と、普通のバージョン指定（`"4.3.6"`）の違いは何か。
3. Drizzle のスキーマを変えたあと、DB に反映するまでに実行するコマンドを2つ挙げよ。
4. `"👍".length` が 2 になるのはなぜか。200文字の判定に何を使っているか。
5. Hono RPC で、ルートを別々の文（`app.get(...)` を並べる）で書くと何が困るか。
6. web が API のソースではなく `.d.ts` を読むようにしたのはなぜか。

---

## 次のフェーズ（フェーズ2）でやること
- セッションとユーザーの自動作成：名前の生成（単語＋数字）、ULID、Cookie の発行、トークンのハッシュ化
- 自作ミドルウェア `session` で `c.set("user", ...)` する
- API のテスト環境（`@cloudflare/vitest-pool-workers`）を入れる
