/**
 * 字数メーター。200 字詰め原稿用紙(ペラ)1枚を 20 字 × 10 行のマスで描き、
 * 書いた字数だけマスを埋める。上限を超えたら、紙の外枠を朱にする(添削の朱筆)。マスは塗りつぶさず、超えたことだけを知らせる。
 *
 * 原稿用紙は縦書きで右上から書き始めるが、入力欄は横書きなので、
 * マスも左上から右へ、行ごとに下へ埋める(入力と同じ向きにして、読み違えないように)。
 *
 * マスの並びは飾りなので aria-hidden にする。字数は、隣の「残り N」の数字で伝える。
 */
const COLS = 20;
const ROWS = 10;
const CELLS = COLS * ROWS; // 200 = MAX_POST_LENGTH

export function GenkoMeter({ used }: { used: number }) {
  const over = used > CELLS;
  return (
    <div
      aria-hidden="true"
      className={`grid w-full max-w-60 grid-cols-20 ${over ? "border-2 border-shu" : "border border-rule-strong"}`}
    >
      {Array.from({ length: CELLS }, (_, i) => (
        <span
          // マスの位置は変わらないので、番号を key にしてよい
          // biome-ignore lint/suspicious/noArrayIndexKey: 上のとおり
          key={i}
          className={`aspect-square border-rule ${i % COLS !== COLS - 1 ? "border-r" : ""} ${
            i < CELLS - COLS ? "border-b" : ""
          } ${i < used ? "bg-ink/75" : ""}`}
        />
      ))}
    </div>
  );
}
