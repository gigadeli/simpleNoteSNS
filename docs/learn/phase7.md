# フェーズ7 解説：Turnstile・レート制限・CSP・BAN 逃れの見分け

このフェーズのゴールは「ボットや荒らしに強くし、BAN した人が作り直してきても見分けられる」ことです。

完成したもの：
- **Turnstile**：ユーザーを作るときと投稿するときに、ボットでないかを裏で確かめる（ほとんどの人には何も表示されない）
- **レート制限**：ユーザー作成は同じ IP から1分に5人、投稿は1人1分に5件、コメントは10件、リアクションは60回まで
- **CSRF 対策**：別のサイトからのフォーム送信を 403 にする
- **CSP**：ビルド時に作ったインラインスクリプト以外は実行させない
- **痕跡の記録**：書き込みのたびに IP（ハッシュ化）・端末 ID・ブラウザ環境を記録する
- **BAN の目印**：BAN するときに痕跡から目印を作り、一致した新しいアカウントを自動で BAN、または「要確認」の印を付ける
- **管理画面**：ユーザーの痕跡と「痕跡が重なる別のアカウント」の表示、IP での検索、目印の一覧
- **定期実行**：毎日、90日より古い痕跡と期限切れの目印を消す

デプロイは、Cloudflare のアカウントでの作業（ログイン・リソースの作成）が必要なので、手順だけをまとめた（6章）。

---

## 1. 書き込みリクエストの流れ

```
POST /api/posts
  │
  ├─ csrf()             … Origin が同じサイトか（フォーム形式のときだけ確認）
  ├─ session            … Cookie からユーザーを特定
  ├─ requireUser        … 未ログインなら 401
  ├─ rateLimit          … 1人1分に5件を超えたら 429
  ├─ requireTurnstile   … トークンを siteverify で確かめる。だめなら 400 / 403
  ├─ traceUser          … 痕跡を記録し、BAN の目印と照合（一致したら自動 BAN）
  ├─ requireActiveUser  … BAN されていたら 403（↑で BAN された人もここで止まる）
  ├─ validate("form")   … 本文と画像のチェック
  └─ ハンドラ
```

**軽い順に並べる**のがコツ。レート制限は KV のような外部ストレージを使わないので速い。Turnstile は外部の API を呼ぶ。痕跡の記録は D1 に書き込む。先に安いチェックで弾けば、高い処理を無駄に動かさずに済む。

---

## 2. 追加・変更したファイル

### API（apps/api）

| ファイル | 役割 |
|---------|------|
| `wrangler.jsonc` | `ratelimits`（4つ）、`triggers.crons`、`secrets.required` |
| `migrations/0001_traces.sql` | `user_traces`・`ban_signals` テーブル、`users.flag_reason` |
| `src/middleware/rate-limit.ts` | `rateLimit(バインディング名, キーの作り方)` |
| `src/middleware/turnstile.ts` | `requireTurnstile(action)` |
| `src/middleware/trace.ts` | `traceUser`：痕跡の記録と目印の照合 |
| `src/lib/trace.ts` | 痕跡を集める（IP の HMAC、IP の範囲、指紋） |
| `src/lib/ban-signals.ts` | 目印の作成・照合・判定、古いデータの削除 |
| `src/lib/cleanup.ts` | 定期実行（`scheduled`） |
| `src/routes/session.ts` | ユーザー作成時に、レート制限・Turnstile・痕跡の記録 |
| `src/index.ts` | `csrf()`、`HTTPException` をそのまま返す、`scheduled` を export |
| `src/admin/routes/users.ts` | IP での検索、印での絞り込み、BAN と同時に目印を作る、痕跡と関連アカウント |
| `src/admin/routes/signals.ts` | 目印の一覧と削除 |
| `test/fetch-mock.ts` | テスト中の外部 fetch（siteverify・JWKS）の差し替え |
| `test/protection.test.ts`、`test/traces.test.ts` | 今回のテスト（20件） |

### フロント（apps/web）

| ファイル | 役割 |
|---------|------|
| `lib/client-info.ts` | 端末 ID（localStorage）とブラウザ環境の収集 |
| `lib/api.ts` | すべての API リクエストに `X-Device-Id` と `X-Client-Info` を付ける |
| `lib/turnstile.ts` | Turnstile のスクリプトを必要なときに読み込み、トークンを取る |
| `lib/session.ts`、`lib/posts.ts` | ユーザー作成・投稿のときに `X-Turnstile-Token` を付ける |
| `lib/fetcher.ts` | `errorMessage()`：エラーコードを画面の文にする |
| `scripts/write-headers.mjs` | ビルド後に `out/_headers`（CSP など）を書き出す |
| `app/(public)/layout.tsx` | 記録している情報の告知 |
| `components/admin/user-detail.tsx`、`signals-panel.tsx` | 管理画面の詳細と目印タブ |

---

## 3. ポイント解説

### 3-1. Turnstile（`middleware/turnstile.ts`、`lib/turnstile.ts`）

```
ブラウザ                                       Worker
  turnstile.render(..., { action: "post" })
    → 裏でボットかどうかを判定
    → トークン（5分有効・1回だけ使える）
  POST /api/posts  X-Turnstile-Token: ...  →  siteverify に secret とトークンを送る
                                               → { success, action, hostname }
```

- **サーバーで確かめないと意味がない**。ボットはブラウザを使わずに API を直接呼べるので、「ブラウザで Turnstile を通った」ことは何の保証にもならない。
- **action と hostname も確かめる**。別の操作用のトークンや、別のサイトで取ったトークンを使い回されないように。
- **テスト用のキー**：サイトキー `1x00000000000000000000AA`、シークレット `1x0000000000000000000000000000000AA` は必ず成功する（localhost でも使える）。テスト用のキーは action を返さず、hostname は常に `example.com` なので、そのときだけ照合を省いている。
- **トークンは1回しか使えない**ので、操作のたびにウィジェットを作り、使ったら `turnstile.remove()` で消す。
- **スクリプトは必要になったときに読み込む**。タイムラインを見るだけの人に余計な通信をさせない。
- **トークンはヘッダーで送る**（`X-Turnstile-Token`）。JSON でも multipart でも同じミドルウェアで扱えるし、Zod のスキーマ（RPC の型）を汚さない。
- 秘密鍵がなければ 503（フェーズ6と同じ fail closed）。

### 3-2. レート制限（`middleware/rate-limit.ts`）

```jsonc
"ratelimits": [
  { "name": "RL_POST", "namespace_id": "1002", "simple": { "limit": 5, "period": 60 } }
]
```

```ts
const { success } = await c.env.RL_POST.limit({ key: `u:${user.id}` });
if (!success) return c.json({ error: "rate_limited" }, 429);  // Retry-After: 60
```

- `period` は **10 秒か 60 秒**しか選べない。
- 数は **Cloudflare の拠点ごと**に数えられ、**おおよその値**。少し超えることもある。スパムの勢いを落とす目的なら十分。厳密な上限が要るなら Durable Objects を使う。
- **キーの選び方**：公式ドキュメントは IP をキーにすることを勧めていない（携帯回線などで大勢が1つの IP を共有するため）。ログイン後の操作は**ユーザー ID**、ユーザーがまだいないユーザー作成だけ **IP** にした。
- ローカル（`wrangler dev`・Vitest）では疑似的に動く。
- **未確認のこと**：レート制限バインディングが無料プランで使えるかは、公式ドキュメントに明記が見つからなかった。デプロイのときに確かめる。

**テストで困ったこと**：既存のテストに「1人で25件投稿してページングを確かめる」ものがあり、5件目で 429 になった。テストは本物の制限で動かし、投稿者を5人に分けて直した。また、ユーザー作成は IP 単位の制限なので、テストの `signUp()` は毎回ランダムな IP（`10.x.x.x`）を付けるようにした。

### 3-3. CSRF 対策（`hono/csrf`）

CSRF は、別のサイトのページに仕込んだフォームから、利用者の Cookie 付きで書き込みを送らせる攻撃。

- Cookie は `SameSite=Lax` なので、別サイトからの POST には Cookie が付かない。これだけでもほぼ防げる。
- 念のため Hono の `csrf()` を `/api/*` に付けた。**フォーム形式（multipart など）の POST** に対して、`Origin` か `Sec-Fetch-Site` が同じサイトであることを求める。
- JSON の POST は、別サイトからは CORS の事前確認（preflight）なしには送れないので、もともと防げている。

**つまずいた点**：別サイトからの送信のテストが 403 ではなく **500** になった。`csrf()` は `HTTPException` を投げる作りで、`app.onError` が全部 500 にしていたため。`onError` で `HTTPException` ならそのレスポンスを返すようにした。

### 3-4. CSP をハッシュで作る（`scripts/write-headers.mjs`）

CSP（Content-Security-Policy）は「このページで実行してよいスクリプト」をブラウザに伝える仕組み。XSS でスクリプトが紛れ込んでも、許可していなければ実行されない。

**問題**：Next.js は HTML の中に `<script>self.__next_f.push(...)</script>` のようなインラインスクリプトを書き出す。

| 方法 | static export で使えるか |
|------|------------------------|
| `'unsafe-inline'` | 使えるが、インラインスクリプトを全部許すので XSS 対策の意味がほぼなくなる |
| nonce（リクエストごとの乱数） | 使えない。HTML は作り置きなので、毎回違う値を入れられない |
| **ハッシュ** | **使える**。ビルドされた HTML の中身は決まっているので、ハッシュを事前に計算できる |

そこで、`next build` の後に HTML からインラインスクリプトを全部取り出して SHA-256 を計算し、`script-src 'sha256-...'` に並べた `out/_headers` を書き出す。

```
/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-...' ... https://challenges.cloudflare.com; ...
```

- `_headers` は Workers Static Assets の機能。静的ファイルを返すときに付けるヘッダーを書ける（Worker が返すレスポンスには付かない。API には Hono の `secureHeaders` が付けている）。
- Turnstile のために `script-src` と `frame-src` に `https://challenges.cloudflare.com` を足した。
- `style-src` は `'unsafe-inline'` を許した。React の `style={{...}}` 属性のため。CSS ではスクリプトを実行できないので、script-src ほど危険ではない。
- `img-src blob:` は投稿画面の画像プレビュー（`URL.createObjectURL`）のため。
- `frame-ancestors 'none'`：ほかのサイトの iframe に埋め込ませない（クリックジャッキング対策）。
- ブラウザで開いて、CSP 違反のエラーが出ないこと、Turnstile が動くことを確認した。

### 3-5. 痕跡の記録（`lib/trace.ts`）

| 情報 | 取り方 | 偽装のしやすさ | 別人と重なる可能性 |
|------|-------|--------------|------------------|
| 端末 ID | localStorage のランダムな UUID | 消せば変わる | ほぼない |
| IP | `CF-Connecting-IP` ヘッダー | VPN で変わる | 携帯回線は多い |
| IP の範囲 | IPv4 の /24、IPv6 の /48 | VPN で変わる | 多い |
| 指紋 | 画面・GPU・タイムゾーン・canvas など | 変えにくい | 同じ機種だと多い（特に iPhone） |
| 国・ASN | Cloudflare が付ける `request.cf` | VPN で変わる | とても多い（表示用） |

**どれも決め手にならない**。だから組み合わせて使い、強さに応じて扱いを変える（3-7）。

**IP を HMAC でハッシュ化する理由**：

```
ただの SHA-256(IP) → IPv4 は約43億通りしかないので、全部計算すれば数分で元に戻せる
HMAC-SHA256(秘密鍵, IP) → 秘密鍵を知らなければ総当たりできない
```

- 秘密鍵（`TRACE_SECRET`）は DB とは別の場所（Workers の Secret）に置く。DB だけが漏れても IP は分からない。
- それでも「同じ IP かどうか」は分かるので、照合には困らない。
- 管理画面で IP 検索するときは、管理用 Worker でも同じ秘密鍵でハッシュ化して照合する。
- 表示用には末尾を伏せた形（`203.0.113.*`）だけを保存する。

**`CF-Connecting-IP` を使う理由**：Cloudflare が接続元を見て付けるヘッダーなので、利用者には偽れない。`X-Forwarded-For` は利用者が自由に付けられるので信用しない。

**IPv6 の範囲**：IPv6 は1つの家庭に /48〜/64 がまとめて割り当てられ、末尾は端末ごと・時間ごとに変わることが多い。そのため完全一致だけでなく範囲（/48）でも見る。`2001:db8::1` のような省略形は、8つのブロックに展開してから先頭3つを取る（省略の仕方が違っても同じ範囲になるように）。

**同じ環境なら行を増やさない**：

```ts
db.insert(userTraces).values({...}).onConflictDoUpdate({
  target: [userTraces.userId, userTraces.traceKey],   // UNIQUE(user_id, trace_key)
  set: { lastSeenAt: now, hits: sql`hits + 1` },
});
```

`trace_key` は（IP のハッシュ、端末 ID、指紋、User-Agent）をまとめたハッシュ。毎回1行増やすと D1 の容量と書き込み枠を消費するので、UPSERT で回数だけ数える。

**ブラウザ指紋（`lib/client-info.ts`）**：
- 画面サイズ・色深度・devicePixelRatio・タイムゾーン・言語・CPU コア数・メモリ・タッチ点数・WebGL の GPU 名・canvas の描画結果。
- **canvas**：同じ図形と文字を描いても、OS・GPU・フォント・アンチエイリアスの違いで画素がわずかに変わる。その画素のハッシュを取る。
- ハッシュ（`fp_hash`）は**サーバー側で計算する**。ブラウザから送るのは元の値だけ。指紋の定義をサーバーで管理でき、元の値は管理画面で確認できる。
- ヘッダーは ASCII しか送れないので、JSON を `encodeURIComponent` してから送る。壊れていたら無視する（エラーにはしない）。

### 3-6. 照合を1回の通信で（`middleware/trace.ts`）

```ts
const [, matched] = await db.batch([
  upsertTrace(db, user.id, trace, now),          // 痕跡を保存
  findMatchingSignals(db, user.id, trace, now),  // 一致する目印を探す
]);
```

`db.batch` は SELECT も入れられ、それぞれの結果が配列で返る。書き込みと読み取りを1回の通信にまとめられる。ユーザー作成のときは、ユーザー・セッション・痕跡・照合の4つを1つの batch にした。

### 3-7. 目印と、一致したときの扱い（`lib/ban-signals.ts`）

| 目印 | 期限 | 一致したら |
|------|------|-----------|
| 端末 ID | 無期限 | 自動で BAN |
| IP | 7日 | **目印より後に作られた**アカウントは自動で BAN、前からいる人は要確認 |
| 指紋 | 180日 | 要確認の印だけ |
| IP の範囲 | 7日 | 要確認の印だけ |

- **IP を「後から作られたアカウント」に限る理由**：携帯回線では1つの IP を大勢で共有している。前から普通に使っている人を巻き込まないため。BAN 逃れは「BAN された後に作り直す」ので、新しいアカウントに絞っても目的は果たせる。
- **指紋で自動 BAN しない理由**：同じ機種・同じ OS・同じ設定の iPhone は、指紋がほぼ同じになる。
- **IP に期限を付ける理由**：IP はしばらくすると別の人に割り当て直される。
- **BAN を解除したら、その人から作った目印も消す**。
- 自動 BAN は `admin_logs` に `system` の操作として残る。理由は `users.flag_reason`（`auto_ban:device:Mochi1780` など）に入れ、管理画面に表示する。

### 3-8. 関連アカウントの探し方（`admin/routes/users.ts`）

1. そのユーザーの痕跡から、端末 ID・IP・指紋・IP の範囲の値を集める
2. `WHERE device_id IN (...) OR ip_hash IN (...) OR ...` で、ほかのユーザーの痕跡を探す（それぞれの列にインデックスがある）
3. ユーザーごとにまとめ、「どの種類で重なったか」を記録する
4. 強い一致（端末 ID > IP > 指紋 > IP の範囲）から順に並べる

### 3-9. 古いデータを消す（Cron Triggers、`lib/cleanup.ts`）

```jsonc
"triggers": { "crons": ["0 18 * * *"] }   // 毎日 18:00 UTC = 日本時間 3:00
```

- Worker の `scheduled()` が呼ばれる。Hono アプリは `fetch` だけなので、`export default { fetch: app.fetch, scheduled }` にした。
- 90日より古い痕跡と、期限切れの目印を消す。ただし **BAN 中のユーザーの痕跡は残す**（関連アカウントを調べるため）。
- 痕跡は個人に結びつく情報なので、**必要以上に持ち続けない**。何を記録しているかは画面の下に書いた。

### 3-10. Secret の扱いと、2つの落とし穴

```jsonc
// wrangler.jsonc
"secrets": { "required": ["TRACE_SECRET", "TURNSTILE_SECRET_KEY"] }
```

- 値は書かない。本番は `wrangler secret put 名前`、ローカルは `.dev.vars`。
- `secrets.required` に名前を書くと、`wrangler types` が `Env` に型を足してくれる。

**落とし穴1**：`secrets.required` を書くと、`wrangler dev` は **`.dev.vars` のうち列挙した名前しか読み込まない**。`--var` で渡した値も Worker に届かなかった。管理用 Worker にも書いたところ、ローカル専用の `ADMIN_DEV_EMAIL` が渡らなくなり、管理画面が 503 になった。管理用には書かないことにした。結果として、**公開用 Worker には `ADMIN_DEV_EMAIL` が絶対に渡らない**ようになり、かえって安全になった。

**落とし穴2**：Worker のエントリーファイル（`src/index.ts`）で定数（`TRACE_RETENTION_MS`）を名前付き export したら、`wrangler dev` が起動しなくなった。

```
Incorrect type for map entry 'TRACE_RETENTION_MS': the provided value is not of type 'function or ExportedHandler'
```

エントリーファイルの名前付き export は「エントリーポイント」（ほかの Worker から呼べるハンドラやクラス）として読み込まれるため。Vitest はモジュールを直接 import するので、**テストでは気づけなかった**。定数と関数は `lib/cleanup.ts` に移した。

### 3-11. テストで外部への fetch を差し替える（`test/fetch-mock.ts`）

- siteverify（Turnstile）と JWKS（Access）を、URL ごとに登録した関数で返す。登録のない URL への fetch はテストを失敗させる（気づかないうちに外へ通信しないように）。
- フェーズ6の管理画面のテストは独自に `fetch` を差し替えていたが、それだとユーザー作成時の siteverify が失敗する。URL ごとの登録方式にまとめた。
- `vitest.config.ts` で Secret のテスト用の値を渡し、`.dev.vars` がない環境（CI）でも動くようにした。

---

## 4. テスト（API 80件、うち今回 20件）

**Turnstile・レート制限・CSRF（6件）**
- ユーザー作成・投稿：トークンがなければ 400、検証に失敗したら 403
- シークレットキーがなければ 503
- 同じ IP からのユーザー作成は1分に5人まで
- 投稿は1人1分に5件まで。ほかの人には影響しない
- 別のサイトからのフォーム送信は 403

**痕跡（4件）**
- IPv4 /24・IPv6 /48 の範囲と、伏せた表示
- ユーザー作成時に記録される。どの列にも生の IP が入っていない
- 同じ環境なら hits が増え、環境が変われば別の行
- 壊れた `X-Client-Info` や端末 ID は無視する

**目印（6件）**
- 端末 ID：作り直した直後に自動 BAN、投稿は 403、ログは `system`
- IP：後から作られたアカウントは自動 BAN、前からいる人は要確認だけ
- 指紋だけの一致は要確認だけ
- BAN を解除すると目印も消える
- 目印を選ばずに BAN したら、目印は作られない
- 既存のアカウントでも、BAN された端末からコメントしたら BAN

**管理 API・定期実行（4件）**
- 痕跡が重なるアカウントを強い一致から順に返す
- IP アドレスで検索、印のあるユーザーで絞り込み
- 目印の一覧と削除（ログに残る）
- 古い痕跡と期限切れの目印を消し、BAN 中の人の痕跡は残す

---

## 5. 動作確認（ブラウザ）

1. Cookie のない状態で開く → Turnstile（テスト用キー）を通ってユーザー「Mochi1780」が作られた。CSP 違反のエラーは出なかった
2. D1 の `user_traces` に、IP（`127.0.0.*`）・国（JP）・事業者・端末 ID・指紋・画面サイズ・GPU 名が記録されていた（ローカルの `wrangler dev` でも `request.cf` には本物の値が入る）
3. 管理画面で Mochi1780 を BAN（端末 ID・IP・指紋の目印を作る）
4. セッションを消して（Cookie を消したのと同じ状態）開き直す → 新しいユーザー「Capybara3127」が作られ、投稿すると「このアカウントは投稿できません」
5. 管理画面で Capybara3127 に「自動BAN（Mochi1780 と端末 ID が一致）」と表示され、関連アカウントに Mochi1780（端末 ID・IP・指紋・IP の範囲が一致）が出た
6. 操作ログに「（自動）自動 BAN」が残った

---

## 6. デプロイの手順（未実施）

Cloudflare のアカウントでの作業が必要なので、手順だけをまとめる。

```powershell
# 1. ログイン（ブラウザが開く）
pnpm --filter @app/api exec wrangler login

# 2. D1 と R2 を作る。表示された database_id を wrangler.jsonc と wrangler.admin.jsonc に書く
pnpm --filter @app/api exec wrangler d1 create simple-note-sns
pnpm --filter @app/api exec wrangler r2 bucket create simple-note-sns-images

# 3. マイグレーションを本番の D1 に適用する
pnpm --filter @app/api db:migrate:remote
```

4. Turnstile のウィジェットをダッシュボードで作る（ホスト名に `simple-note-sns.<アカウント>.workers.dev` を登録）。
   - サイトキー → `apps/web/.env.production` に `NEXT_PUBLIC_TURNSTILE_SITE_KEY=...`
   - シークレットキー → 5 で登録

```powershell
# 5. Secret を登録する(TRACE_SECRET は十分に長いランダムな文字列。両方の Worker に同じ値)
pnpm --filter @app/api exec wrangler secret put TRACE_SECRET
pnpm --filter @app/api exec wrangler secret put TURNSTILE_SECRET_KEY
pnpm --filter @app/api exec wrangler secret put TRACE_SECRET -c wrangler.admin.jsonc

# 6. ビルドしてデプロイ
pnpm build
pnpm --filter @app/api exec wrangler deploy
pnpm --filter @app/api deploy:admin
```

7. 管理用 Worker に Access をかける（フェーズ6の手順）。
8. 確認すること：
   - レート制限バインディングが無料プランで使えるか（デプロイでエラーにならないか）
   - `_headers` の CSP が付いているか、Turnstile が本番のキーで動くか
   - Cron Trigger がダッシュボードに表示されているか

---

## 7. 今回やらなかったこと

- 痕跡の照合を、リアクションのたびには行っていない（書き込みの回数が多く、D1 の書き込み枠を使うため。リアクションは BAN の確認だけ）
- Cookie 以外の場所（IndexedDB など）への端末 ID の保存（「すべてのサイトデータを消す」をされると消える）
- 要確認の人を、まとめて確認・解除する画面
- 本番へのデプロイ

---

## 8. 復習用の問い

1. 書き込みのミドルウェアを「レート制限 → Turnstile → 痕跡の記録」の順にしたのはなぜか。
2. Turnstile のトークンをサーバーで siteverify しないと、何が起こるか。action と hostname も確かめるのはなぜか。
3. レート制限のキーに、ユーザー作成では IP、投稿ではユーザー ID を使ったのはなぜか。
4. Workers Rate Limiting の数え方の特徴（拠点ごと・おおよそ）は何か。厳密に数えたいときはどうするか。
5. static export の Next.js で、CSP に nonce ではなくハッシュを使ったのはなぜか。
6. `csrf()` のテストが 500 になった原因は何か。
7. IP アドレスを、ただの SHA-256 ではなく HMAC でハッシュ化するのはなぜか。
8. 端末 ID・IP・指紋のそれぞれについて、偽装のしやすさと、別人と重なる可能性を説明せよ。
9. IP の目印で自動 BAN するのを「目印より後に作られたアカウント」に限ったのはなぜか。指紋だけで自動 BAN しないのはなぜか。
10. 痕跡を毎回1行増やさず、UPSERT で hits を数えるのはなぜか。
11. `secrets.required` を書くと `wrangler dev` の動きがどう変わるか。それをどう利用したか。
12. Worker のエントリーファイルで定数を export すると、なぜ起動に失敗するのか。テストで気づけなかったのはなぜか。
