/**
 * 本文の中の URL をリンクにして表示する。
 * 切り分けは @app/shared の splitLinks(http / https だけをリンクにする)。
 *
 * - 新しいタブで開く。rel の意味:
 *     noopener   … 開いた先のページから、このページを操作させない
 *     noreferrer … 開いた先に、どのページから来たかを送らない
 *     nofollow ugc … 利用者が書いたリンクだと検索エンジンに伝える(宣伝目的の書き込みの効果を下げる)
 * - 見た目は本文と同じ黒に下線(monochrome。空色は主要なボタンとフォーカスだけに使う)
 * - break-all: 長い URL は途中で折り返して、横にはみ出さないようにする
 */
import { splitLinks } from "@app/shared";

export function LinkifiedText({ text }: { text: string }) {
  return splitLinks(text).map((part, i) =>
    part.type === "url" ? (
      <a
        // 切り分けた結果の順番は本文が同じなら変わらないので、位置を key にしてよい
        // biome-ignore lint/suspicious/noArrayIndexKey: 上のとおり
        key={i}
        href={part.value}
        target="_blank"
        rel="noopener noreferrer nofollow ugc"
        className="break-all underline underline-offset-2 hover:decoration-2"
      >
        {part.value}
      </a>
    ) : (
      part.value
    ),
  );
}
