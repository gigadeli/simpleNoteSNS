/**
 * 「1文字」の数え方。
 *
 * JavaScript の `"👍".length` は 2 になる(UTF-16 のコード単位で数えるため)。
 * 家族の絵文字 "👨‍👩‍👧" は 8 になる。これをユーザーは「1文字」と感じる。
 *
 * 人が見て1文字と感じる単位を「書記素クラスタ(grapheme cluster)」と呼び、
 * `Intl.Segmenter` で数えられる。ブラウザ・Node.js・Workers のどれでも使える。
 */
const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });

export function countGraphemes(text: string): number {
  let count = 0;
  for (const _ of segmenter.segment(text)) count++;
  return count;
}
