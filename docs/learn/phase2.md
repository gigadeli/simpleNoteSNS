# フェーズ2 解説：匿名ユーザーの自動作成とセッション

このフェーズのゴールは「初めてアクセスした人に自動でユーザーを作り、次に来たときも同じ人だと分かる」ことです。

完成したもの：`http://localhost:8787/` を開くと「ようこそ、Ringo1247 さん」と表示され、リロードしても同じ名前のまま。

---

## 1. 全体の流れ

```
ブラウザ                                   Worker (Hono)                         D1
  │ GET /api/me ─────────────────────────▶ session ミドルウェア
  │                                         Cookie なし → user = null
  │                                         requireUser → 401
  │ ◀──────────────────────────────── 401
  │ POST /api/session ───────────────────▶ ユーザー名とトークンを生成
  │                                         batch で INSERT ─────────────────▶ users, sessions
  │ ◀─ 201 + Set-Cookie: __Host-sid=<token>; HttpOnly; Secure; SameSite=Lax
  │
  │（次回以降）
  │ GET /api/me  Cookie: __Host-sid=<token> ▶ sha256(token) で検索 ─────────▶ sessions ⋈ users
  │ ◀──────────────────────────────── 200 { user }
```

---

## 2. 追加・変更したファイル

### API（apps/api）

| ファイル | 役割 |
|---------|------|
| `src/lib/id.ts` | ULID の発行 |
| `src/lib/token.ts` | セッショントークンの生成と SHA-256 ハッシュ化 |
| `src/lib/names.ts` | ユーザー名の生成（単語100語 × 4桁 = 100万通り） |
| `src/lib/session-cookie.ts` | Cookie の名前と属性を1か所にまとめたもの |
| `src/lib/db-errors.ts` | UNIQUE 制約違反の判定 |
| `src/lib/public-user.ts` | DB の行を「画面に出してよい形」に変換する |
| `src/middleware/session.ts` | `session`（Cookie → user）と `requireUser`（未ログインなら 401） |
| `src/routes/session.ts` | `POST /api/session` |
| `src/routes/me.ts` | `GET /api/me` |
| `vitest.config.ts`、`test/*` | Workers ランタイム上で動くテスト |

### フロント（apps/web）

| ファイル | 役割 |
|---------|------|
| `lib/session.ts` | `ensureSession()`：/api/me → 401 なら /api/session |
| `components/session-provider.tsx` | セッションを Context で配る。`useSession()` で取り出す |
| `components/header.tsx` | ヘッダーに自分の名前を表示する |

---

## 3. ポイント解説

### 3-1. ID に ULID を使う理由（`lib/id.ts`）

```
01JF3Z8K5Q 2M7X9C4T6V8B0N1PQR
└ 時刻 48bit └ ランダム 80bit
```

- 先頭が時刻なので、**文字列として並べ替えると作成順になる**。フェーズ3のタイムラインで「`id` の降順 = 新しい順」として、そのままカーソルに使える。
- UUID v4 は完全にランダムなので、この性質がない（UUID v7 なら ULID と同じく時刻順になる）。
- `monotonicFactory()`：同じミリ秒に複数作っても、必ず前より大きい値になるようにする。

### 3-2. トークンはハッシュにして保存する（`lib/token.ts`）

- トークン：32バイトの暗号学的乱数（`crypto.getRandomValues`）。推測は事実上不可能。
- DB には `SHA-256(トークン)` だけを保存する。**DB の中身が漏れても、Cookie の値は復元できない**。
- パスワードの保存には bcrypt や Argon2 のような「わざと遅いハッシュ」を使うが、ここでは不要。パスワードは人が考えた短い文字列なので総当たりで破られやすいが、このトークンは256bitの乱数なので総当たりが成り立たないから。
- Workers には Web Crypto API が標準で入っているので、ライブラリなしで書ける。

### 3-3. Cookie の属性（`lib/session-cookie.ts`）

```
Set-Cookie: __Host-sid=...; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax
```

| 属性 | 意味 | 防げるもの |
|------|------|-----------|
| `HttpOnly` | JavaScript（`document.cookie`）から読めない | XSS でトークンを盗まれること |
| `Secure` | HTTPS でしか送らない（localhost は例外） | 通信の盗聴 |
| `SameSite=Lax` | 他のサイトから送られる POST には Cookie を付けない | CSRF |
| `__Host-` 接頭辞 | `Secure`、`Path=/`、`Domain` なしでないとブラウザが受け付けない | サブドメインから偽の Cookie を差し込まれること |
| `Max-Age` | 有効期間（秒）。ここでは1年 | — |

ブラウザで `document.cookie` を実行すると空文字が返る。これは HttpOnly が効いているから（動作確認で確認済み）。

### 3-4. 名前の重複は「作ってみて、ぶつかったらやり直す」（`routes/session.ts`）

```ts
for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    await db.batch([insertUser, insertSession]);
  } catch (err) {
    if (isUniqueViolation(err, "users.name")) continue; // 別の名前でやり直す
    throw err;
  }
  ...
}
```

- 先に `SELECT` で重複を調べる方法では、**調べた直後に別のリクエストが同じ名前を登録する可能性（競合状態）**が残る。確実に重複を防げるのは DB の UNIQUE 制約だけなので、制約に任せる方が確実で、クエリも1回少ない。
- `db.batch([...])`：複数のクエリを1回の通信で送り、**トランザクションとして**実行する。片方が失敗すれば両方とも取り消されるので、「ユーザーだけできてセッションがない」状態にならない。
- Drizzle はエラーを `DrizzleQueryError` で包んで、元のエラーを `cause` に入れることがある。そのため `isUniqueViolation` は `cause` もたどって調べている。

### 3-5. `last_seen_at` の更新は間引き、`waitUntil` で裏で行う（`middleware/session.ts`）

- 毎リクエスト更新すると、D1 の書き込み枠（1日10万行）を消費する。**1時間に1回だけ**更新する。
- `c.executionCtx.waitUntil(promise)`：「レスポンスを返した後もこの処理を続けてよい」と Workers に伝える。利用者を待たせずに書き込める。

### 3-6. ミドルウェアで型を絞り込む（`requireUser`）

```ts
export const requireUser = createMiddleware<{ Variables: { user: UserRow } }>(...)
```

- アプリ全体では `user: UserRow | null`（未ログインでも通るため）。
- Hono は、ルートに付けたミドルウェアの型をアプリの型と**交差型（`&`）で合成する**。
  `(UserRow | null) & UserRow` → `UserRow`
- その結果、`requireUser` を付けたハンドラでは `c.get("user")` が null にならない型になる。`!`（非 null アサーション）を書かずに済む。

### 3-7. Hono RPC の落とし穴：ミドルウェアが返すレスポンスは型に入らない（`web/lib/session.ts`）

```ts
const me = await api.api.me.$get();
if (me.ok) { ... }
me.status === 401  // ← 型エラー:「200 と 401 は重ならない」
```

- Hono RPC は、**ハンドラの `c.json(..., status)` からレスポンスの型を作る**。`requireUser` ミドルウェアが返す 401 は型に含まれない。
- 対処：いったん `const status: number = me.status;` として受ける。
- 別の方法として、401 を `HTTPException` で投げて `onError` で JSON にする設計もあるが、どちらにしても型には現れない。「RPC の型 = ハンドラが返すもの」と覚えておく。

### 3-8. React StrictMode で POST が2回飛ぶ問題（`web/lib/session.ts`）

- 開発時の StrictMode は、副作用が正しく片付けられるかを確かめるために、**`useEffect` をわざと2回実行する**。
- 何も対策しないと、`POST /api/session` が同時に2回飛び、ユーザーが2人作られて Cookie が上書きされる。
- 対策：モジュールスコープの `pending` に**最初の Promise を保存して使い回す**。失敗したときだけ `null` に戻して再挑戦できるようにする。
- 本番ビルド（static export）では StrictMode の二重実行は起きない。そのため `localhost:8787` での確認ではこの問題は再現しない。`pnpm dev:web`（:3000）で開発するときに効く対策。フェーズ3で確認済み：`http://127.0.0.1:3000` を Cookie なしで開くと、`/api/me` と `/api/session` はどちらも1回だけ呼ばれ、ユーザーは1人だけ作られた（詳しくは phase3.md）。

### 3-9. localStorage は「表示用のキャッシュ」だけ

- 認証には使わない（認証は HttpOnly Cookie だけ）。
- 次に開いたとき、API の応答を待たずにヘッダーに名前を出すために使う（読み込み中は薄く表示）。
- static export の HTML はビルド時に作られるので、そこでは `localStorage` を読めない。必ず `useEffect` の中で読む。

---

## 4. テスト（`apps/api/test/`）

`@cloudflare/vitest-plugin` を使い、**本番と同じ Workers ランタイム（workerd）の中で**テストを動かしている。

- `vitest.config.ts`：`readD1Migrations()` でマイグレーションの SQL を読み、`TEST_MIGRATIONS` バインディングとして渡す。
- `test/apply-migrations.ts`：テーブルを作り、`beforeEach` で全テーブルを空にする。
  - 最初は「テストごとに DB が自動でリセットされる」と考えていたが、同じファイル内のテストではデータが残った（「ユーザーは1人のはず」が3人になって失敗）。そのため、テストごとに明示的に消すようにした。
- `test/helpers.ts`：`app.request(url, init, env, ctx)` でサーバーを立てずにリクエストを送る。`waitOnExecutionContext(ctx)` で `waitUntil` の処理が終わるのを待つ。

テストの内容（9件）：

- Cookie の属性（`__Host-`、`HttpOnly`、`Secure`、`SameSite=Lax`）
- DB にトークンではなくハッシュが保存されること
- 同じ Cookie で呼んでもユーザーが増えないこと（冪等性）
- でたらめな Cookie や期限切れのセッションは無効になること
- 名前の形式
- UNIQUE 制約違反を判定できること

**パッケージ名の変更に注意**：`@cloudflare/vitest-pool-workers` は `@cloudflare/vitest-plugin` に名前が変わり、旧パッケージは非推奨になった。設定の書き方も `defineWorkersConfig` から、Vite プラグインの `cloudflareTest()` に変わっている。

```powershell
pnpm --filter @app/api test
```

---

## 5. その他の変更

- `.gitattributes`（`* text=auto eol=lf`）：Windows で作ったファイルに CRLF が混ざり、Biome のフォーマットチェックで引っかかったため、改行を LF に統一した。
- `biome.json`：テストファイルでは `!`（非 null アサーション）を許可した。`*.md` は Biome の対象から外した（表の整形が崩れるため）。

---

## 6. 今回やらなかったこと（後のフェーズ）

- Turnstile によるボット対策、`/api/session` のレート制限 → フェーズ7
- BAN されたユーザーの書き込み禁止 → 書き込み API を作るフェーズ3以降
- 期限切れセッションの定期削除（Cron Triggers）→ 必要になったら
- Cookie を消すと別人になる問題（引き継ぎコード）→ スコープ外

---

## 7. 復習用の問い

1. DB にトークンをそのまま保存せず、ハッシュにするのはなぜか。bcrypt を使わなくてよいのはなぜか。
2. `HttpOnly`、`SameSite=Lax`、`__Host-` は、それぞれ何を防ぐか。
3. ユーザー名の重複チェックを、SELECT で事前に行わないのはなぜか。
4. `db.batch()` を使わずに INSERT を2回に分けると、何が起こりうるか。
5. `requireUser` を付けたハンドラで、`c.get("user")` が null にならない型になる仕組みは何か。
6. `GET /api/me` の 401 が Hono RPC の型に現れないのはなぜか。
7. StrictMode で POST が2回飛ぶのはなぜか。どう防いだか。
