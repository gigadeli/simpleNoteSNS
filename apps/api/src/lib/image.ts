/**
 * 画像ファイルの判定と、R2 のキー。
 *
 * ファイルの種類は、ブラウザが付けた Content-Type や拡張子ではなく、
 * ファイル先頭のバイト列(マジックバイト)で判定する。
 * Content-Type や拡張子は送る側が自由に書き換えられるので、信用できないため。
 *
 *   WebP: "RIFF" + 4バイト(サイズ) + "WEBP"
 *   JPEG: FF D8 FF
 *
 * 受け付けるのはこの2種類だけ。ブラウザ側で必ず WebP(未対応のブラウザでは JPEG)に
 * 変換してから送るため。PNG・GIF・SVG は受け付けない(SVG は中に script を書けるので特に危険)。
 */
export type ImageType = { contentType: "image/webp" | "image/jpeg"; ext: "webp" | "jpg" };

/** 画像の種類と、ファイルに書かれた実際の幅・高さ */
export type ImageInfo = ImageType & { width: number; height: number };

/**
 * 画像の種類と実寸を、ファイルのヘッダー部分から読む。読めなければ null。
 *
 * 幅と高さはブラウザの申告ではなく、ファイルの中身から取る。申告を信じると、1MB 以内でも
 * 30000×30000 のような画像を置けてしまい、見た人のブラウザがデコードでメモリを使い切る
 * (いわゆる解凍爆弾)。ここではヘッダーを読むだけで、画素はデコードしない(CPU 時間はほぼ使わない)。
 */
export function inspectImage(b: Uint8Array): ImageInfo | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    const size = webpSize(b);
    return size && { contentType: "image/webp", ext: "webp", ...size };
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    const size = jpegSize(b);
    return size && { contentType: "image/jpeg", ext: "jpg", ...size };
  }
  return null;
}

type Size = { width: number; height: number };

/** i バイト目(範囲外は 0) */
const at = (b: Uint8Array, i: number) => b[i] ?? 0;

/**
 * WebP: "RIFF" サイズ "WEBP" の後ろ(12バイト目)に最初のチャンクがあり、種類ごとに書き方が違う。
 *   VP8X(拡張形式): 24バイト目から「幅-1」「高さ-1」を 3バイトずつ(リトルエンディアン)
 *   VP8 (非可逆):   23バイト目に 9D 01 2A、その後ろに幅・高さを 14bit ずつ
 *   VP8L(可逆):     21バイト目が 0x2F、その後ろに「幅-1」「高さ-1」を 14bit ずつ詰めて書く
 */
function webpSize(b: Uint8Array): Size | null {
  if (b.length < 30) return null;
  const chunk = String.fromCharCode(...b.subarray(12, 16));
  if (chunk === "VP8X") {
    // 20バイト目は機能の印。0x02 はアニメーション。ブラウザの縮小処理は静止画しか出さないので、
    // 動く WebP は受け付けない(1フレームの大きさが範囲内でも、フレームを大量に並べられるため)
    if (at(b, 20) & 0x02) return null;
    return {
      width: 1 + (at(b, 24) | (at(b, 25) << 8) | (at(b, 26) << 16)),
      height: 1 + (at(b, 27) | (at(b, 28) << 8) | (at(b, 29) << 16)),
    };
  }
  if (chunk === "VP8 " && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return {
      width: (at(b, 26) | (at(b, 27) << 8)) & 0x3fff,
      height: (at(b, 28) | (at(b, 29) << 8)) & 0x3fff,
    };
  }
  if (chunk === "VP8L" && b[20] === 0x2f) {
    const bits = at(b, 21) | (at(b, 22) << 8) | (at(b, 23) << 16) | (at(b, 24) << 24);
    return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
  }
  return null;
}

/**
 * JPEG: FF D8 の後ろに「FF 種類 長さ(2バイト) 中身」の区切り(セグメント)が並ぶ。
 * 長さを使って次々に読み飛ばし、SOF(画像の大きさを書いたセグメント。C0〜CF のうち
 * C4・C8・CC を除く)を見つけたら、その中の高さ・幅(各2バイト、ビッグエンディアン)を読む。
 */
function jpegSize(b: Uint8Array): Size | null {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = at(b, i + 1);
    if (marker === 0xff) {
      i++; // 区切りの前の詰め物(FF が続く)は飛ばす
      continue;
    }
    const len = (at(b, i + 2) << 8) | at(b, i + 3);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        height: (at(b, i + 5) << 8) | at(b, i + 6),
        width: (at(b, i + 7) << 8) | at(b, i + 8),
      };
    }
    if (len < 2) return null;
    i += 2 + len;
  }
  return null;
}

/** R2 のキー: posts/{投稿ID}/{画像ID}.{拡張子} */
export function imageKey(postId: string, imageId: string, ext: string): string {
  return `posts/${postId}/${imageId}.${ext}`;
}

/**
 * /img/* で配信してよいキーの形。
 * ULID は Crockford の Base32(I, L, O, U を除く英数字)で26文字。
 */
export const IMAGE_KEY_PATTERN =
  /^posts\/[0-9A-HJKMNP-TV-Z]{26}\/[0-9A-HJKMNP-TV-Z]{26}\.(webp|jpg)$/;
