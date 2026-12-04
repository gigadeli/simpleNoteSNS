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
- Color: なし(白黒と灰色。色はエラーの赤 red-700 だけ)。2026-12-04 にユーザーの指示で空色をやめた
- Type: OS 標準のゴシック体。数字は tabular-nums で桁をそろえる(等幅フォントは使わない)。Web フォントは読み込まない
- Keep: ワードマーク「simpleNote」(太字のゴシック)、ユーザーの印(user-glyph.tsx の白黒の模様)
- Style: monochrome on web(黒い帯・ユーザーの印・角丸の階層。一般用ページのみ。管理画面は対象外), 2026-12-04

## Accepted
- (なし)

## Off limits
- 管理画面(/admin): 一般用とは別の Worker。スタイルの対象外
