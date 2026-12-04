/**
 * ユーザーの「印」。匿名の SNS で顔写真がない代わりに、ユーザー ID から白黒の模様を作る。
 *
 * - 5×5 のマスを左右対称に塗る(左3列を決め、右2列は鏡写し)。対称にすると、ただの乱数より「形」に見える
 * - 同じ ID からは必ず同じ模様になる(FNV-1a ハッシュのビットでマスを決める)。保存は不要
 * - 飾りなので読み上げない(名前は隣に文字で出ている)
 */
const N = 5;

/** 32bit の FNV-1a ハッシュ。速く、文字列の小さな違いでも結果が大きく変わる */
function fnv1a(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function cells(id: string) {
  const hash = fnv1a(id);
  const on: [number, number][] = [];
  // 左3列 × 5行 = 15 ビットを使う
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < 3; x++) {
      if ((hash >>> (y * 3 + x)) & 1) {
        on.push([x, y]);
        if (x < 2) on.push([N - 1 - x, y]); // 鏡写し(真ん中の列は1つだけ)
      }
    }
  }
  return on;
}

export function UserGlyph({ id, size = 40 }: { id: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="-1 -1 7 7"
      // 地は薄い灰色、模様は黒。角は少しだけ丸める(ボタンの丸、画像の角丸と区別する)
      className="shrink-0 rounded-md bg-neutral-100"
      shapeRendering="crispEdges"
    >
      {cells(id).map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#000" />
      ))}
    </svg>
  );
}
