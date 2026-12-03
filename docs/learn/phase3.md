# フェーズ3 解説：テキスト投稿とタイムライン（無限スクロール）

このフェーズのゴールは「投稿でき、それが新しい順に縦に流れ、下までスクロールすると続きが読み込まれる」ことです。

完成したもの：
- `/`：タイムライン。20件ずつ無限スクロールで読み込む。自分の投稿には「削除」ボタンが出る。右下に ＋ ボタン
- `/post`：投稿画面。残り文字数を表示し、Ctrl+Enter でも投稿できる

---

## 1. 追加・変更したファイル

### shared（packages/shared/src/schemas.ts）

| スキーマ | 用途 |
|---------|------|
| `createPostSchema` | POST /api/posts の入力（本文。空は不可） |
| `timelineQuerySchema` | GET /api/posts のクエリ（`cursor`、`limit`） |
| `postSchema` / `timelineResponseSchema` | 画面に出す投稿の形 |

投稿の形には、フェーズ4以降で使う `images`、`reactionCounts`、`myReactions`、`commentCount` も**最初から入れておいた**。後のフェーズで形を変えると、フロントもまとめて直す必要が出てくるため。

### API（apps/api）

| ファイル | 役割 |
|---------|------|
| `src/routes/posts.ts` | `GET /api/posts`、`POST /api/posts`、`DELETE /api/posts/:id` |
| `src/lib/validator.ts` | zValidator のラッパー。400 エラーの形をそろえる |
| `src/middleware/session.ts` | `requireActiveUser`（BAN されたユーザーを 403 で弾く）を追加 |
| `test/posts.test.ts` | 投稿 API のテスト（12件） |

### フロント（apps/web）

| ファイル | 役割 |
|---------|------|
| `components/providers.tsx` | `QueryClientProvider` と `SessionProvider` をまとめる |
| `lib/posts.ts` | `useTimeline`、`useCreatePost`、`useDeletePost`（TanStack Query） |
| `lib/fetcher.ts` | `parseResponse`（Hono 公式）と、エラーコードを取り出す `errorCode` |
| `components/timeline.tsx` | 無限スクロール |
| `components/post-card.tsx` | 投稿1件の表示 |
| `components/relative-time.tsx` | 「3分前」の表示 |
| `app/post/page.tsx` | 投稿画面 |

---

## 2. ポイント解説

### 2-1. カーソル方式のページング（`routes/posts.ts`）

```sql
SELECT ... FROM posts
WHERE deleted_at IS NULL AND id < :cursor   -- 前のページの最後の ID より古いもの
ORDER BY id DESC
LIMIT 21                                    -- 20件 + 1件
```

**オフセット方式（`LIMIT 20 OFFSET 40`）を使わない理由**

| | オフセット方式 | カーソル方式 |
|---|---|---|
| 読み込み中に新しい投稿が増えたとき | 1件ずれて、**同じ投稿が2回表示される** | ずれない（ID を基準にしているため） |
| 深いページの速さ | OFFSET 分を読み飛ばすので**だんだん遅くなる** | インデックスで直接その位置から読むので一定 |
| D1 の「読んだ行数」（無料枠） | 読み飛ばした行も数えられる | 返す分だけ |

- ULID は時刻順に並ぶので「`id` の降順 = 新しい順」になり、`id` をそのままカーソルに使える（フェーズ2で ULID を選んだ理由）。
- **1件多く取る**：21件取れたら「次のページがある」と分かる。`count(*)` を別に実行しなくてよい。

### 2-2. インデックスが効いているかを確かめる（`EXPLAIN QUERY PLAN`）

テストの中で、クエリの実行計画を確認している。

```
SEARCH posts USING INDEX idx_posts_timeline (deleted_at=? AND id<?)
```

- `USING INDEX idx_posts_timeline`：フェーズ1で作った `(deleted_at, id)` の複合インデックスが使われている。
- `USE TEMP B-TREE FOR ORDER BY` が**出ていない**：並べ替えのための一時領域を使っていない。インデックスがすでに `id` 順に並んでいるので、そのまま読むだけでよい。
- インデックスの列の順番が大事。`WHERE deleted_at IS NULL`（等しい条件）を先、`id`（範囲と並べ替え）を後にする。

### 2-3. N+1 クエリを避ける

投稿20件それぞれについて画像やリアクションを取りに行くと、1 + 20 + 20 回のクエリになる（N+1 問題）。

```ts
// 20件分の ID でまとめて1回ずつ取る
db.select().from(postImages).where(inArray(postImages.postId, ids))
db.select().from(reactions).where(and(eq(reactions.userId, me), inArray(reactions.postId, ids)))
```

- 取ってきた結果は、JavaScript 側で投稿ごとに振り分ける。
- 2つのクエリは互いに関係がないので、`Promise.all` で並列に実行している。

### 2-4. 入力チェックとエラーの形（`lib/validator.ts`）

```ts
.post("/", requireActiveUser, validate("json", createPostSchema), async (c) => {
  const { body } = c.req.valid("json"); // trim 済み・200文字以内が保証された値
```

- `validate()` を通った値だけがハンドラに届く。ハンドラの中でもう一度チェックしなくてよい。
- エラーのレスポンスは `{ error: "validation_error", issues: [{ path, message }] }` にそろえている。
- `z.coerce.number()`：URL のクエリは必ず文字列で届くので、`"20"` を数値の `20` に変換する。

### 2-5. Hono RPC と `parseResponse`（`lib/fetcher.ts`）

最初は自作の `unwrap()` で「成功なら JSON、失敗なら例外」にしていたが、型エラーになった。

```
Property 'items' does not exist on type '{ error: "validation_error"; issues: ... }'
```

- **原因**：`validate()` は**ハンドラと同じように `c.json(..., 400)` を返す**ので、400 のレスポンスも RPC の型に含まれる（フェーズ2の `requireUser` の 401 は型に入らなかったのと対照的）。その結果、`res.json()` の型が「成功の形 | エラーの形」になり、自作の関数では成功の形だけに絞り込めなかった。
- **解決策**：Hono 公式の `parseResponse()`（`hono/client`）を使う。**2xx のレスポンスの型だけを取り出し**、失敗したら `DetailedError` を投げてくれる。
- API が返したエラーコード（`"banned"` など）は、`DetailedError` の `detail.data.error` に入っている。`errorCode(err)` で取り出す。

### 2-6. TanStack Query

| 機能 | 使っている場所 | 説明 |
|------|--------------|------|
| `useInfiniteQuery` | `useTimeline` | ページごとのデータを `pages[]` として持つ。`getNextPageParam` が返したカーソルで、`fetchNextPage()` が続きを取る |
| `setQueryData` | `useCreatePost` | 投稿に成功したら、**再取得せずに**キャッシュの先頭へ直接差し込む（リクエストを1回節約） |
| 楽観的更新 | `useDeletePost` | `onMutate` で先に画面から消し、`onError` で元に戻す。`cancelQueries` で、取得中の古いデータに上書きされないようにする |
| `staleTime: 30秒` | `providers.tsx` | 30秒以内は再取得しない |
| `refetchOnWindowFocus: false` | `providers.tsx` | タブに戻るたびに**読み込み済みの全ページ**を取り直すのを止める（無料枠の節約） |

`QueryClient` を `useState(() => new QueryClient())` で作っているのは、再レンダリングのたびにキャッシュが作り直されないようにするため。

### 2-7. 無限スクロール（`components/timeline.tsx`）

- 一番下に空の `<div ref={sentinelRef} />`（目印）を置き、`IntersectionObserver` で「目印が画面に入ったら `fetchNextPage()`」とする。
- `scroll` イベントを毎回監視するより軽い（ブラウザが交差を判定してくれる）。
- `rootMargin: "400px"`：画面の下端より 400px 手前で読み始め、待ち時間を見せない。

### 2-8. 投稿本文の表示（`components/post-card.tsx`）

- `whitespace-pre-wrap`：改行をそのまま表示する。
- `break-words`：長い URL などを折り返す。
- **XSS 対策**：React は `{post.body}` を自動でエスケープするので、本文に `<script>` が書かれていても実行されない。`dangerouslySetInnerHTML` は使わない。

### 2-9. 論理削除と権限チェック

- `DELETE /api/posts/:id`：存在しなければ 404、他人の投稿なら 403、自分の投稿なら `deleted_at` を入れて 204。
- 行を消さない（論理削除）のは、管理画面（フェーズ6）で経緯を確認できるようにするため。
- 削除は `requireUser`（BAN されていても自分の投稿は消せる）、投稿は `requireActiveUser`（BAN されていたら 403）。

---

## 3. 動作確認で分かったこと

### 3-1. Git Bash の curl で日本語を送ると文字化けする
- テスト用の投稿を `curl -d '{"body":"シード投稿 🌸"}'` で作ったら、DB に文字化けして保存された。Windows の Git Bash では、コマンドラインの引数が Windows のコードページ（CP932）で渡されるため。
- Node.js の `fetch` で作り直したら正しく保存された。**日本語のテストデータは、スクリプトかファイル（`--data-binary @file.json`）で送る**。

### 3-2. Next.js 16 の開発サーバーは、別ホストからの開発用リソースを拒否する
- `http://127.0.0.1:3000` で開くと「読み込み中…」のまま止まった。ログには `Blocked cross-origin request to Next.js dev resource /_next/hmr from "127.0.0.1"` と出ていた。
- `next.config.ts` の開発用設定に `allowedDevOrigins: ["127.0.0.1"]` を追加して解決した。

### 3-3. フェーズ2で未確認だった StrictMode の二重 POST → 防げていた
- `localhost` と `127.0.0.1` は **Cookie が別**（Cookie はホスト名ごとに保存される。ポートは区別しない）。そのため、`http://127.0.0.1:3000` を開くと「Cookie のない初回アクセス」を再現できる。
- 開発サーバー（StrictMode 有効）で開いた結果：
  - `/api/me` と `/api/session` は**どちらも1回だけ**呼ばれた
  - users テーブルの件数は 4 → 5（1人だけ増えた）
  - リロードしても同じ名前のままで、`/api/session` は呼ばれなかった

### 3-4. `next dev` が `apps/web/AGENTS.md` を自動で作る
- Next.js 16 の `next dev` は、AI エージェント向けの説明ファイル `AGENTS.md` を自動で生成する（`agentRules: false` と `experimental.agentUpgrade: false` で止められる）。

---

## 4. 今回やらなかったこと

- 画像の添付 → フェーズ4
- リアクションとコメント → フェーズ5（`myReactions` などの項目はすでにレスポンスに入っている）
- 「新着 n 件」の通知 → 後で追加（`refetchOnWindowFocus` を切ったため、今は手動でリロードする）
- 投稿のレート制限 → フェーズ7

---

## 5. 復習用の問い

1. オフセット方式ではなくカーソル方式にした理由を2つ挙げよ。
2. `LIMIT 21` で21件取るのはなぜか。
3. `EXPLAIN QUERY PLAN` で `USE TEMP B-TREE FOR ORDER BY` が出ないことは、何を意味するか。
4. N+1 クエリとは何か。このフェーズではどう避けたか。
5. `requireUser` の 401 は RPC の型に入らないのに、`validate()` の 400 は入るのはなぜか。
6. 投稿成功時に `invalidateQueries`（再取得）ではなく `setQueryData` を使った理由は何か。
7. 楽観的更新で `cancelQueries` を呼ぶのはなぜか。
8. `localhost` と `127.0.0.1` で Cookie が別になることを、テストでどう活用したか。
