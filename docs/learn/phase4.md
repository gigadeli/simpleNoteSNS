# フェーズ4 解説：画像の添付（ブラウザで圧縮 → R2 に保存 → Worker から配信）

このフェーズのゴールは「投稿に画像を2枚まで付けられ、タイムラインに表示され、タップで拡大できる」ことです。

完成したもの：
- 投稿画面で画像を選ぶと、**ブラウザの中で**長辺1600pxに縮小し、WebP に変換してプレビューする
- 投稿すると R2 に保存され、タイムラインに表示される（1枚なら元の縦横比、2枚なら正方形で横並び）
- 画像をタップすると、`<dialog>` で拡大表示する

---

## 1. 全体の流れ

```
[ブラウザ]
  File（例: 5.4MB の PNG）
    → createImageBitmap でデコード（EXIF の向きを反映）
    → canvas に 1600px 以内で描く（EXIF の GPS 情報などはここで消える）
    → toBlob("image/webp", 0.8)  → 24KB の WebP
  FormData: body, images[], dims[]（"1600x1067"）
        │ POST /api/posts（multipart/form-data）
        ▼
[Worker]
  validate("form") … 2枚以内、1枚1MB以内、本文か画像のどちらかがある
  sniffImageType … 先頭のバイト列で WebP / JPEG か確かめる
  R2.put(posts/{postId}/{imageId}.webp)
  D1.batch([INSERT posts, INSERT post_images])   … 失敗したら R2 の画像を消す
        │
        ▼
[ブラウザ] <img src="/img/posts/.../....webp" loading="lazy">
        │ GET /img/*
        ▼
[Worker] R2.get → Cache-Control: public, max-age=31536000, immutable
         （2回目以降はブラウザのキャッシュから表示され、Worker まで届かない）
```

---

## 2. 追加・変更したファイル

| ファイル | 役割 |
|---------|------|
| `apps/api/wrangler.jsonc` | R2 バインディング `IMAGES` を追加 |
| `apps/api/src/lib/post-form.ts` | 投稿フォーム（multipart）の Zod スキーマ |
| `apps/api/src/lib/image.ts` | マジックバイトによる判定、R2 のキーの形 |
| `apps/api/src/routes/posts.ts` | 投稿を multipart に変更、削除時に R2 の画像も消す |
| `apps/api/src/routes/images.ts` | `GET /img/*`（R2 から配信、ETag と 304） |
| `apps/api/test/images.test.ts` | 画像のテスト（11件） |
| `apps/web/lib/image-resize.ts` | ブラウザでの縮小・WebP 変換 |
| `apps/web/app/post/page.tsx` | 画像の選択・プレビュー・削除 |
| `apps/web/components/post-images.tsx` | タイムラインでの画像表示とライトボックス |
| `packages/shared/src/constants.ts` | `MAX_IMAGE_BYTES`（1MB）、`IMAGE_MAX_EDGE`（1600px） |

---

## 3. ポイント解説

### 3-1. 画像の変換はブラウザでやる（`lib/image-resize.ts`）

| 理由 | 説明 |
|------|------|
| CPU 時間 | Workers 無料プランの CPU 時間は1リクエスト10ms。画像のデコードと再圧縮にはまったく足りない |
| 通信量 | 5MB の写真を送ってからサーバーで縮小するより、先に縮小して数百KBにしてから送る方が速い |
| R2 の容量 | 無料枠は10GB。1枚を小さくするほど多く保存できる |

**プライバシー上の効果**：canvas に描き直すと、元のファイルの **EXIF（撮影場所の GPS 座標、カメラの機種、撮影日時など）がすべて消える**。スマホの写真をそのまま公開すると自宅の場所が分かってしまうことがあるので、これは大事な副作用。

**写真の向き**：スマホの写真は「横向きのまま保存し、EXIF で『90度回して表示して』と指示する」ことがある。`createImageBitmap` は既定で EXIF の向きを反映した画素を返すので、そのまま描けば正しい向きになる。

**Safari への対応**：Safari などは `toBlob("image/webp")` に対応しておらず、**エラーを出さずに PNG を返してくる**。そのため `blob.type` を確かめ、WebP でなければ JPEG で書き出し直している。サーバーが WebP と JPEG の両方を受け付けるのはこのため。

**サイズの調整**：1MB を超えたら画質を 0.8 → 0.65 → 0.5 と下げてやり直す。

### 3-2. multipart/form-data と `[]` 付きのキー（`lib/post-form.ts`）

JSON ではファイルを送れないので、`multipart/form-data` で送る。

```
body      = "画像2枚のテスト投稿 📷"
images[]  = (WebP のバイナリ)
images[]  = (WebP のバイナリ)
dims[]    = "1600x1067"
dims[]    = "800x1600"
```

- **キーの末尾の `[]`**：Hono のフォーム解析は、キーが `[]` で終わると**1件でも配列**にしてくれる。`[]` がないと「1件なら値そのもの、2件なら配列」になり、扱いが面倒になる（Hono のソース `validator.js` で確認した）。
- **Hono RPC が型を作ってくれる**：`validate("form", schema)` にすると、フロントの `api.api.posts.$post({ form: {...} })` に `"images[]": File[]` という型が付く。`hc` は配列の値を同じキーで1件ずつ `append` してくれる。
- **幅と高さはブラウザから受け取る**：縮小したのはブラウザなので、正確な値が分かっている。サーバーで画像を解析して求めることもできるが、CPU を使う。改ざんされても表示の縦横比がずれるだけなので、信用してよいと判断した。
  - **2026-12-05 に変更**：脆弱性診断で「申告を信じると、1MB 以内でも寸法の極端に大きい画像(解凍爆弾)を置ける」と指摘された。いまは `dims[]` を受け取らず、サーバーがファイルのヘッダーから幅・高さを読み(`inspectImage`。画素はデコードしないので CPU はほぼ使わない)、長辺 1600px を超えれば 400(`image_too_large`)にしている。
- `z.instanceof(File)`：`File` は Workers とブラウザにはあるが、shared パッケージの TS 設定（`lib: ES2024`）にはない。そのため、このスキーマは shared ではなく API 側に置いた。

### 3-3. ファイルの種類はマジックバイトで判定する（`lib/image.ts`）

```
WebP: 52 49 46 46 (RIFF)  xx xx xx xx (サイズ)  57 45 42 50 (WEBP)
JPEG: FF D8 FF
```

- ブラウザが付ける `Content-Type` やファイル名の拡張子は、**送る側が自由に書き換えられる**。信用できるのは中身だけ。
- テスト「Content-Type を偽っても、中身が PNG なら 400」で確認している。
- **SVG は受け付けない**：SVG は XML で、中に `<script>` を書ける。同じオリジンから配信すると XSS の入口になる。
- 配信するときは、保存時に判定した Content-Type を返し、`X-Content-Type-Options: nosniff`（secureHeaders が付ける）でブラウザに中身を推測させない。

### 3-4. R2 と D1 をまたぐ処理の後始末（`routes/posts.ts`）

```
1. R2.put（画像）
2. D1.batch（posts と post_images）  ← ここで失敗したら
3.   → R2.delete（1 で置いた画像）
```

- R2 と D1 をまたぐトランザクションはない。**片方だけ成功した状態**が起こりうるので、後始末を自分で書く。
- 順番を「R2 → D1」にしている理由：逆にすると、D1 に行があるのに画像がない（＝壊れた画像が表示される）状態が一瞬でも起こりうる。今の順番なら、失敗しても「誰からも参照されない画像が R2 に残る」だけで、利用者には見えない。
- 投稿を削除したときは、R2 の画像も `waitUntil` で消す（容量の節約と、消した画像が URL で見られ続けないようにするため）。

### 3-5. 画像の配信とキャッシュ（`routes/images.ts`）

```
Cache-Control: public, max-age=31536000, immutable
ETag: "..."
```

- 画像は一度保存したら中身が変わらない（変えるときは新しいキーで保存する）。そのため `immutable` で「1年間、サーバーに問い合わせずに使ってよい」と伝える。
- 動作確認：リロードしても画像のリクエストは `transferSize: 0`（ブラウザのキャッシュから表示）で、**Worker のリクエスト数も R2 の読み取り回数も増えなかった**。
- ブラウザが `If-None-Match`（ETag）付きで問い合わせてきたら、`R2.get(key, { onlyIf: headers })` で条件付き取得をする。変わっていなければ R2 は本体なしで返すので、304 を返す。
- **キーの形を正規表現で制限**：`posts/{ULID}/{ULID}.(webp|jpg)` 以外は 404。バケット内のほかのファイルを読ませないため。
- Cache API（`caches.default`）は今は使わない。公式ドキュメントでは独自ドメインでの動作だけが明記されていて、`*.workers.dev` での動作ははっきりしないため（フェーズ6で確認。独自ドメインに移ったら検討する）。

### 3-6. 表示の工夫（`components/post-images.tsx`）

- **`width` / `height` 属性**：画像が読み込まれる前から表示領域が確保され、読み込み後にレイアウトがずれる（CLS）のを防ぐ。
- **`loading="lazy"`**：画面に近づくまで読み込まない。通信量と R2 の読み取り回数の節約になる。
- **`<dialog>` と `showModal()`**：背景の操作を止める・Esc で閉じる・フォーカスを閉じ込める、をブラウザが標準でやってくれる。ライブラリが要らない。
- `next/image` を使わない理由：static export では Next.js の画像最適化サーバーが動かない。代わりにブラウザ側で縮小してから保存している。

### 3-7. プレビュー用 URL の解放（`app/post/page.tsx`）

- `URL.createObjectURL(file)` で作った URL は、**明示的に解放するまでメモリに残る**。
- 画像を削除したとき・画面を離れるときに `URL.revokeObjectURL` で解放している。
- `<input type="file">` の値を空に戻しておくと、同じファイルをもう一度選んでも `onChange` が発火する。

---

## 4. テスト（API 32件、うち画像 11件）

- WebP と JPEG を1枚ずつ保存でき、R2 の Content-Type と D1 の並び順が正しい
- 画像だけの投稿はできる / 本文も画像もない投稿はできない
- 3枚以上・1MB 超・中身が PNG・`dims[]` の数の不一致は 400
- `/img/*`：Content-Type、長期キャッシュのヘッダー、`nosniff`、ETag での 304、不正なキーは 404
- 投稿を削除すると R2 の画像も消える

テスト用の画像は、**先頭だけ本物と同じマジックバイトにした偽のデータ**（`fakeImage.webp()` など）。サーバーは中身を解析しないので、これで十分。

---

## 5. 動作確認

ブラウザの中で canvas を使って 3000×2000 と 1200×2400 の PNG を作り、`DataTransfer` でファイル入力欄に渡して試した（実際にファイルを選んだときと同じ処理が動く）。

| | 元の画像 | 縮小後 | 送信サイズ |
|---|---|---|---|
| 横長 | 3000×2000（5.4MB の PNG） | 1600×1067 | 24KB（WebP） |
| 縦長 | 1200×2400（2.4MB の PNG） | 800×1600 | 12KB（WebP） |

（単純なグラデーションの画像なので、実際の写真ではもっと大きくなる）

ローカルの R2 の中身は `apps/api/.wrangler/state/v3/r2/` に保存されている。

---

## 6. 今回やらなかったこと

- アップロード中の進捗表示（`fetch` では送信の進捗が取れない。必要なら `XMLHttpRequest` を使う）
- GIF アニメーション（canvas で描き直すと1コマ目だけになる）
- 誰からも参照されない画像の定期削除（D1 の書き込み失敗時の後始末が漏れた場合に備えるもの。Cron Triggers で作れる）

---

## 7. 復習用の問い

1. 画像の縮小をサーバーではなくブラウザで行う理由を3つ挙げよ。
2. canvas に描き直すと消える情報は何か。それはなぜ大事か。
3. Safari で WebP を書き出せないとき、何が起こるか。どう対応したか。
4. フォームのキーを `images[]` のように `[]` で終わらせるのはなぜか。
5. ファイルの種類を Content-Type ではなくマジックバイトで判定するのはなぜか。SVG を受け付けないのはなぜか。
6. R2 への保存と D1 への書き込みを「R2 → D1」の順にしたのはなぜか。
7. `Cache-Control: immutable` を付けると、無料枠の何が節約できるか。
8. `<img>` に `width` と `height` を付けるのはなぜか。
