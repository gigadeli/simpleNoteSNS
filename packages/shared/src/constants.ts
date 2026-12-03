/**
 * フロント(Next.js)と API(Hono)の両方で使う定数。
 * 片方だけ変えて食い違う、という事故を防ぐために shared パッケージに置く。
 */

/** 投稿本文の最大文字数(書記素で数える。詳しくは text.ts) */
export const MAX_POST_LENGTH = 200;

/** コメント本文の最大文字数 */
export const MAX_COMMENT_LENGTH = 200;

/** 1投稿あたりの画像の最大枚数 */
export const MAX_IMAGES_PER_POST = 2;

/** 画像1枚あたりの最大サイズ(サーバー側の上限)。ブラウザ側で約500KB以下に圧縮してから送る */
export const MAX_IMAGE_BYTES = 1024 * 1024;

/** ブラウザ側で縮小するときの長辺の最大ピクセル数 */
export const IMAGE_MAX_EDGE = 1600;

/** 使えるリアクション。`as const` で文字列リテラルの型として扱う */
export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉"] as const;
export type Reaction = (typeof REACTIONS)[number];

/** タイムラインのキーワード絞り込みの最大文字数 */
export const MAX_SEARCH_LENGTH = 50;

/** タイムラインの期間の絞り込み。値は「今から遡るミリ秒」 */
export const TIMELINE_PERIOD_MS = {
  day: 24 * 60 * 60 * 1000,
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
} as const;
export const TIMELINE_PERIODS = ["day", "week", "month"] as const;
export type TimelinePeriod = (typeof TIMELINE_PERIODS)[number];
