/**
 * 本文を「ただの文字」と「URL」に切り分ける(画面でリンクにするため)。
 *
 *   splitLinks("見て https://example.com/a。")
 *   → [{ type: "text", value: "見て " }, { type: "url", value: "https://example.com/a" }, { type: "text", value: "。" }]
 *
 * HTML を組み立てるのではなく、切り分けた結果を React の要素にする。
 * そのため本文に HTML が入っていても実行されない(React が文字としてエスケープする)。
 *
 * 決めごと:
 * - http:// と https:// で始まるものだけ。javascript: などはリンクにしない
 * - URL に使える ASCII の文字が続く範囲を URL とみなす。日本語の文字が来たらそこで終わる
 *   (「https://example.com/を見て」の「を」以降は含めない)
 * - 末尾の句読点や閉じかっこは、文の一部であることが多いので外す。
 *   ただし URL の中に開きかっこがあって対になる閉じかっこ(Wikipedia の URL など)は残す
 */

export type TextPart = { type: "text" | "url"; value: string };

const URL_PATTERN = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;

/** 末尾にあっても URL の一部とみなさない文字 */
const TRAILING = new Set([".", ",", ";", ":", "!", "?", "'", '"', "*"]);

function count(s: string, ch: string) {
  let n = 0;
  for (const c of s) if (c === ch) n++;
  return n;
}

/** 末尾の句読点と、対になっていない閉じかっこを取り除く */
function trimTrailing(url: string) {
  let end = url.length;
  while (end > 0) {
    const last = url[end - 1] as string;
    const head = url.slice(0, end);
    if (TRAILING.has(last)) end--;
    else if (last === ")" && count(head, "(") < count(head, ")")) end--;
    else if (last === "]" && count(head, "[") < count(head, "]")) end--;
    else break;
  }
  return url.slice(0, end);
}

/**
 * ホスト名(「://」のあと、最初の / ? # まで)に英数字があるか。
 * 「https://」だけや「https://...」のようにホストのないものをリンクにしない。
 * (この共有パッケージはブラウザと Workers の両方で使うので、環境ごとの URL クラスに頼らない)
 */
function hasHost(url: string) {
  const host = url.replace(/^https?:\/\//, "").split(/[/?#]/, 1)[0] ?? "";
  return /[A-Za-z0-9]/.test(host);
}

export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  const push = (type: TextPart["type"], value: string) => {
    if (!value) return;
    const prev = parts.at(-1);
    // 文字どうしが隣り合ったら1つにまとめる(URL とみなさなかった部分など)
    if (prev && prev.type === "text" && type === "text") prev.value += value;
    else parts.push({ type, value });
  };

  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index;
    const url = trimTrailing(match[0]);
    if (!hasHost(url)) continue; // 「https://」だけ、などは文字のまま
    push("text", text.slice(last, start));
    push("url", url);
    last = start + url.length;
  }
  push("text", text.slice(last));
  return parts;
}
