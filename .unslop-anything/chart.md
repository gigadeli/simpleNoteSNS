# Chart

Stack: Next.js 16(静的書き出し)+ React 19 + Tailwind CSS v4、API は Hono。Cloudflare Workers で配信
Platforms: web(スマホとPCのブラウザ)
Visits: on

## Top tasks
1. タイムラインを読み、リアクションとコメントを付ける(/)
2. 200字までの短文と画像2枚までを投稿する(/ の右下「＋」で開くダイアログ)

## Users and context
匿名の利用者が、スマホ片手のすき間時間に流し読みし、ときどき一言書く(推定。未確認)

## Brand
- Color: 空色(Tailwind sky)。白文字のボタンでは sky-700 を使う(コントラストのため)
- Type: 本文は OS の明朝体、名前と操作は OS のゴシック体。数字は tabular-nums(等幅フォントは使わない)。Web フォントは読み込まない
- Keep: ワードマーク「simpleNote」(太字のゴシック)、空色のアクセント
- Style: ペラ(200字詰め原稿用紙。frontend-design で作成)on web(一般用ページのみ。管理画面は対象外), 2026-12-04。トークンは app/globals.css

## Accepted
- (なし)

## Off limits
- 管理画面(/admin): 一般用とは別の Worker。スタイルの対象外
