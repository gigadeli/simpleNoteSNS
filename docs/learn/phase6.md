# フェーズ6 解説：管理画面と Cloudflare Access

このフェーズのゴールは「管理者だけが、ユーザーの BAN・投稿やコメントの削除・操作ログの確認をできる」ことです。

完成したもの：
- 管理用の Worker（`simple-note-sns-admin`）。公開用とは別の URL で配信し、Worker 全体を Cloudflare Access で守る
- `/admin`：タブで切り替える管理画面
  - **ダッシュボード**：ユーザー数・BAN 中の数・投稿数・24時間の投稿数・コメント数
  - **投稿**：本文で検索、ユーザーで絞り込み、削除済みも表示、コメントの表示と削除、投稿の削除
  - **ユーザー**：名前で検索、投稿数、BAN / BAN 解除、「投稿を見る」で投稿タブへ
  - **操作ログ**：誰が・いつ・何をしたか
- 公開用の Worker では `/admin` と `/api/admin/*` は 404

---

## 1. 構成：管理画面を別の Worker にした

```
                    ┌─ simple-note-sns（公開用）───────── /, /post, /api/*, /img/*
ブラウザ ──────────┤                                     /admin → 404
                    │
                    └─ Cloudflare Access（ログイン）
                         └─ simple-note-sns-admin（管理用）── /admin, /api/admin/*, /img/*
                                   │
              両方の Worker が同じ D1・同じ R2・同じ静的ファイル（apps/web/out）を使う
```

### なぜ別の Worker にしたか（設計からの変更）

設計の段階では「1つの Worker のうち、`/admin*` と `/api/admin/*` のパスだけを Access で守る」予定だった。調べると次のことが分かった。

| 方法 | `*.workers.dev` で使えるか |
|------|--------------------------|
| Worker 全体に Access をかける（ダッシュボードの Worker の設定から有効にする） | 使える |
| パスを指定して Access をかける（Access アプリケーションにパスを登録する） | ゾーン（独自ドメイン）が前提。workers.dev で使えるかは確認できなかった |

独自ドメインはまだないので、**Worker 全体を守る方法**が確実に使える。そこで、管理用の機能だけを持つ Worker をもう1つ作り、その Worker を丸ごと守ることにした。

利点：
- **パスの書き間違いで穴が空かない**。管理用の Worker には、Access のログインを通らない限り何も届かない。
- 公開用の Worker には管理用のコードが入っていない（`/api/admin/*` は存在しない）。

作る手間がほとんど増えない理由：
- `wrangler.admin.jsonc` で `main` を `src/admin/index.ts` にし、D1・R2・静的ファイルは公開用と**同じものを指定**するだけ。
- 画像配信の `imagesRoute` などはそのまま使い回せる。

### 2つの wrangler 設定の違い

| | `wrangler.jsonc` | `wrangler.admin.jsonc` |
|---|---|---|
| `name` | `simple-note-sns` | `simple-note-sns-admin` |
| `main` | `src/index.ts` | `src/admin/index.ts` |
| `assets.run_worker_first` | `/api/*`, `/img/*`, `/admin`, `/admin/*` | `/`, `/api/*`, `/img/*` |
| vars | なし | `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` |

- 公開用では `/admin` を Worker に通して **404 を返す**。通さないと、静的ファイルの `admin.html` がそのまま表示されてしまう（データは出ないが、管理画面の存在が見えるのは避けたい）。
- 管理用では `/` を Worker に通して `/admin` へリダイレクトする。通さないと、トップページ（タイムライン）が表示されてしまう。

---

## 2. 追加・変更したファイル

### API（apps/api）

| ファイル | 役割 |
|---------|------|
| `wrangler.admin.jsonc` | 管理用 Worker の設定 |
| `.dev.vars.example` | ローカル開発用の `ADMIN_DEV_EMAIL` の例（`.dev.vars` は Git に入れない） |
| `src/admin/index.ts` | 管理用 Worker の入口。`/` → `/admin`、`/img/*`、`/api/admin/*` |
| `src/admin/types.ts` | 管理用の環境変数と context の型 |
| `src/admin/access.ts` | `requireAdmin`：Access の JWT を検証する |
| `src/admin/lib.ts` | 操作ログの INSERT、LIKE 検索のエスケープ |
| `src/admin/routes/{stats,users,posts,logs}.ts` | 管理 API |
| `src/index.ts` | `/admin` と `/admin/*` は 404 |
| `src/lib/posts.ts` | 投稿の画像削除・コメント数の数え直しを、公開用と管理用で共通化 |
| `test/admin.test.ts` | 管理 API のテスト（16件） |

### フロント（apps/web）

| ファイル | 役割 |
|---------|------|
| `app/(public)/layout.tsx` | 公開画面だけのレイアウト（セッション・ヘッダー） |
| `app/(public)/page.tsx`, `app/(public)/post/page.tsx` | 移動しただけ（URL は変わらない） |
| `app/admin/layout.tsx`, `app/admin/page.tsx` | 管理画面 |
| `components/admin/*.tsx` | 各タブ |
| `lib/admin-api.ts` | `hc<AdminAppType>` のクライアント |
| `next.config.ts` | 開発時の `/api/admin/*` を 8788 番へ転送 |

---

## 3. ポイント解説

### 3-1. Access の JWT を Worker でも検証する（`src/admin/access.ts`）

Access は、ログインを通った人のリクエストにだけ `Cf-Access-Jwt-Assertion` ヘッダーで**署名付きの JWT** を付けて Worker に渡す。

「Access が前にいるなら、Worker 側では何もしなくてよい」とは考えない。設定ミスで Access が外れたときや、別の経路から Worker に届いたときの**最後の砦**として、Worker でも確かめる。

| 確かめること | 意味 |
|-------------|------|
| 署名（`verifyWithJwks`） | Access の公開鍵で検証。偽造されていない |
| `iss` | 自分のチームドメイン（`https://xxx.cloudflareaccess.com`）が発行した |
| `aud` | **この** Access アプリケーション向けに発行された（同じチームの別アプリの JWT を使い回されない） |
| `exp` / `nbf` | 有効期限内 |
| `allowedAlgorithms: ["RS256"]` | アルゴリズムを固定する。JWT のヘッダーに書かれたアルゴリズムを信用すると、`none` や HS256 にすり替える攻撃を受けうる |

- 公開鍵は `${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs` から取る（JWKS 形式）。
- Hono の `hono/jwt` にある `verifyWithJwks` が、JWT ヘッダーの `kid` に合う鍵を選んで検証してくれる。
- 検証を通ったら、JWT の中の `email` を `c.set("adminEmail", ...)` に入れる。操作ログに「誰がやったか」として残す。

### 3-2. 公開鍵をグローバル変数にキャッシュする

```ts
let jwksCache: { url: string; keys: Jwk[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 5 * 60 * 1000;
```

- リクエストのたびに公開鍵を取りに行くと、遅いうえに外部への通信が増える。そこで5分間メモリに置く。
- **Worker のグローバル変数**は、同じインスタンス（isolate）が処理している間は、リクエストをまたいで残る。ただし、いつ消えるかは分からない。
- ここに置いてよいのは「**消えても困らない・誰にとっても同じ値**」だけ。公開鍵はこれに当たる。ユーザーごとのデータを置くと、ほかの人のリクエストから見えてしまう事故になる。
- 鍵は定期的に入れ替わる。検証に失敗したら、キャッシュが古い可能性があるので**1回だけ取り直して再挑戦**する（何度もやり直すと、偽の JWT を送るだけで外部への通信を増やされてしまう）。

### 3-3. 設定がなければ止める（fail closed）

```ts
if (!ACCESS_TEAM_DOMAIN || !ACCESS_AUD) {
  return c.json({ error: "admin_not_configured" }, 503);
}
```

- 設定が空のときに「検証できないので通す」（fail open）にすると、設定し忘れた瞬間に管理画面が誰にでも開いてしまう。
- 「検証できないなら通さない」（fail closed）にしておけば、設定し忘れても困るのは自分だけ（管理画面が開かない）。
- `wrangler.admin.jsonc` の vars は空文字にしてあり、**デプロイしただけの状態では 503** になる。

### 3-4. ローカル開発用の抜け道と、その危険を抑える工夫

ローカルの `wrangler dev` には Access がないので、JWT が付かない。そこで、

```
# apps/api/.dev.vars（Git に入れない）
ADMIN_DEV_EMAIL=dev@localhost
```

があり、**かつ** URL のホストが `localhost` か `127.0.0.1` のときだけ、検証をせずにこのメールアドレスで通す。

- `.dev.vars` は `wrangler dev` のときだけ読まれ、デプロイには含まれない。
- 万一本番に `ADMIN_DEV_EMAIL` を設定してしまっても、本番の URL は localhost ではないので効かない（二重の守り。テストでも確認している）。

**つまずいた点**：最初、JWT のテストが**全部通ってしまった**。調べると、テスト環境（`@cloudflare/vitest-plugin`）も `.dev.vars` を読み込んでいて、テストの URL（`http://localhost/...`）が抜け道の条件に当てはまっていた。テストでは `ADMIN_DEV_EMAIL: undefined` で上書きしてから検証するようにした。**「通るはずのないテストが通る」ときは、テストがそもそも検証したい処理を通っているか疑う**。

### 3-5. テストで JWT を作る（`test/admin.test.ts`）

本物の Access を呼ばずに検証の処理をテストするため、

1. `crypto.subtle.generateKey` で RSA の鍵ペアを作る
2. 公開鍵を JWK 形式で書き出し、`fetch` をモックして `/cdn-cgi/access/certs` の応答にする
3. `hono/jwt` の `sign` で、秘密鍵を使って JWT を作る

これで「正しい JWT」「`aud` が違う」「期限切れ」「`iss` が違う」「別の鍵で署名（`kid` だけ同じ）」をそれぞれ作り、200 / 403 になることを確かめている。`fetch` が1回しか呼ばれないこと（キャッシュが効いていること）も確かめている。

### 3-6. 操作と操作ログを同じ batch に入れる（`src/admin/lib.ts`）

```ts
await db.batch([
  db.update(users).set({ status }).where(eq(users.id, id)),
  insertAdminLog(db, c.get("adminEmail"), status === "banned" ? "ban_user" : "unban_user", id),
]);
```

- `insertAdminLog` は INSERT 文を**作るだけで実行しない**。そのため、操作本体と同じ `db.batch` に入れられる。
- batch はトランザクションなので、「BAN はされたのにログが残っていない」（またはその逆）が起こらない。

### 3-7. LIKE 検索のエスケープ

```ts
const escaped = q.replace(/[\\%_]/g, (ch) => `\\${ch}`);
sql`${column} LIKE ${`%${escaped}%`} ESCAPE '\\'`
```

- `LIKE` では `%`（0文字以上）と `_`（1文字）が特別な意味を持つ。検索語に `%` を入れられると、すべての行に当たってしまう。
- 値はプレースホルダーで渡しているので **SQL インジェクションにはならない**。それとは別の「ワイルドカードとして解釈される」問題。
- `\` を前に付け、`ESCAPE '\'` で「`\` の次の文字はただの文字」と SQLite に伝える。`\` 自体もエスケープする。

### 3-8. 相関サブクエリで、列の名前があいまいになった（バグ）

ユーザー一覧に「投稿数」を出すため、サブクエリを書いた。

```ts
// 最初の書き方（投稿数が常に 0 になった）
postCount: sql`(SELECT count(*) FROM ${posts} WHERE ${posts.userId} = ${users.id} AND ...)`
```

Drizzle は、1つのテーブルだけを読む SELECT の中では、列を `"id"` のように**テーブル名なしで**出力する。そのため SQL は次のようになっていた。

```sql
SELECT ..., (SELECT count(*) FROM "posts" WHERE "user_id" = "id" AND ...) FROM "users"
```

サブクエリの中の `"id"` は、**一番内側のテーブル（posts）の id** と解釈される。つまり「posts.user_id = posts.id」を数えていて、常に 0 だった。

```ts
// 直した書き方：サブクエリ側に別名を付け、外側の列はテーブル名付きで書く
postCount: sql<number>`(SELECT count(*) FROM ${posts} AS p WHERE p.user_id = "users"."id" AND p.deleted_at IS NULL)`
```

- ブラウザでの確認中に「投稿しているユーザーの投稿数が 0」と気づいた。このテストを追加した（`postCount は、削除されていない投稿の数`）。
- **教訓**：ORM の `sql` テンプレートで列を埋め込むとき、実際にどんな SQL になるかは `.toSQL()` で確かめる。

### 3-9. Next.js のルートグループ `(public)`

管理画面に、公開画面のヘッダーや「初回アクセスでユーザーを作る」処理（`SessionProvider`）が入ると困る（管理者を見るたびにユーザーが増えてしまう）。

```
app/
├─ layout.tsx            ← 全画面で共通（html, body, QueryClient）
├─ (public)/
│  ├─ layout.tsx         ← SessionProvider + Header
│  ├─ page.tsx           → URL は "/"
│  └─ post/page.tsx      → URL は "/post"
└─ admin/
   ├─ layout.tsx         ← 管理画面のヘッダー
   └─ page.tsx           → URL は "/admin"
```

- フォルダ名を `( )` で囲むと**ルートグループ**になり、URL には現れない。URL を変えずに、レイアウトだけを分けられる。
- ページを移動したあと、`.next/types` に古い型の情報が残って型チェックが失敗した。ビルドし直すと直った。

### 3-10. 開発サーバーでの転送の順番（`next.config.ts`）

```ts
{ source: "/api/admin/:path*", destination: "http://localhost:8788/api/admin/:path*" }, // 先
{ source: "/api/:path*",       destination: "http://localhost:8787/api/:path*" },       // 後
```

- rewrites は**上から順に**照らし合わせ、最初に当たったものが使われる。
- 逆の順番にすると、`/api/admin/stats` も `/api/:path*` に当たり、公開用の Worker（404）に送られてしまう。より具体的なものを先に書く。

### 3-11. Hono RPC の型を Worker ごとに分ける

- `src/admin/index.ts` で `export type AdminAppType = typeof app` とし、`package.json` の `exports` に `"./admin"` を追加した。
- フロントの `lib/admin-api.ts` で `hc<AdminAppType>("/")` とすれば、管理 API も型付きで呼べる。
- 公開用の `AppType` には管理 API が入っていないので、公開画面のコードから管理 API を呼ぼうとすると型エラーになる。

---

## 4. テスト（API 60件、うち今回 16件）

**requireAdmin（7件）**
- 正しい JWT なら通る。JWKS は2回目からキャッシュを使う
- JWT がなければ 401
- `aud` が違う・期限切れ・`iss` が違う JWT は 403
- 別の鍵で署名された JWT は 403（同じ `kid` を名乗っても通らない）
- 設定がなければ 503
- `ADMIN_DEV_EMAIL` は localhost 以外からでは効かない
- JWT のメールアドレスが操作ログに残る

**ユーザー管理（4件）**
- BAN すると投稿できなくなり、解除すると投稿できる。どちらもログに残る
- 一覧の `postCount` は、削除されていない投稿の数
- 名前で部分一致検索でき、`%` は文字として扱われる
- 存在しないユーザーは 404、不正な status は 400

**投稿・コメント管理（4件）**
- 投稿を削除するとタイムラインから消え、R2 の画像も消え、ログに残る
- コメントを削除するとコメント数も減る
- 本文で検索できる
- stats の数字

**分離（1件）**
- 公開用 Worker には `/api/admin` がなく、`/admin` のページも 404

---

## 5. 動かし方

### ローカル

```
pnpm build                              # web を out/ に書き出す（両方の Worker が使う）
pnpm --filter @app/api dev              # 公開用   http://localhost:8787
pnpm --filter @app/api dev:admin        # 管理用   http://localhost:8788/admin
```

- 2つの `wrangler dev` は、同じ `.wrangler/state`（ローカルの D1・R2）を使うので、データは共通。
- 管理用は `apps/api/.dev.vars` に `ADMIN_DEV_EMAIL=dev@localhost` が必要（`.dev.vars.example` をコピーする）。
- フロントを `next dev` で開発するときは `pnpm dev:web`（`/api/admin/*` は 8788 へ転送される）。

### デプロイ（フェーズ7で実施予定）

1. `pnpm --filter @app/api deploy:admin` で管理用 Worker をデプロイする（この時点では管理 API は 503）
2. ダッシュボード → Workers → `simple-note-sns-admin` → 設定 → ドメインとルート → workers.dev の **Cloudflare Access を有効にする**
3. 作られた Access アプリケーションのポリシーで、自分のメールアドレスだけを許可する
4. アプリケーションの **AUD タグ**と、チームドメイン（`https://<チーム名>.cloudflareaccess.com`）を確認する
5. `wrangler.admin.jsonc` の `ACCESS_TEAM_DOMAIN` と `ACCESS_AUD` に入れて、もう一度デプロイする
6. 管理用 Worker の **Preview URL** も Access で守られているか確認する（守られていなければ無効にする）

---

## 6. 動作確認（ブラウザ）

- 公開用（8787）で `/admin` と `/api/admin/stats` は 404
- 管理用（8788）で `/` を開くと `/admin` にリダイレクトされた
- ダッシュボードに件数が表示された
- ユーザータブで投稿数が正しく表示された（3-8 のバグを直したあと）
- ユーザー「Ringo1247」を BAN → 公開画面から投稿すると「このアカウントは投稿できません」と表示された → BAN を解除
- 操作ログに `ban_user` と `unban_user` が `dev@localhost` の名前で残っていた

---

## 7. 今回やらなかったこと

- 管理者の権限の段階分け（閲覧だけ・削除もできる など）。管理者は自分1人を想定
- 削除した投稿の復元（論理削除なので、作ることはできる）
- 通報機能（利用者からの「この投稿は問題がある」）
- 管理画面の自動更新

---

## 8. 復習用の問い

1. パス単位ではなく、管理用の Worker を別に作って Worker 全体を Access で守ったのはなぜか。
2. Access が前にいるのに、Worker でも JWT を検証するのはなぜか。`aud` を確かめないと何が起こりうるか。
3. `allowedAlgorithms` を `RS256` に固定するのはなぜか。
4. 公開鍵をグローバル変数にキャッシュしてよいのはなぜか。グローバル変数に置いてはいけないものは何か。
5. 設定がないときに 503 を返す（fail closed）のはなぜか。
6. ローカル用の抜け道（`ADMIN_DEV_EMAIL`）が本番で悪用されないよう、どんな工夫をしたか。テストで何につまずいたか。
7. 操作ログの INSERT を、操作と同じ `db.batch` に入れるのはなぜか。
8. LIKE 検索で `%` をエスケープしないと何が起こるか。それは SQL インジェクションとどう違うか。
9. 相関サブクエリの中でテーブル名のない `"id"` は、どのテーブルの列と解釈されるか。
10. ルートグループ `(public)` を使って、何を分けたか。
11. `next.config.ts` の rewrites で、`/api/admin/:path*` を先に書くのはなぜか。
