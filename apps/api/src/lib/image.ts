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

export async function sniffImageType(file: Blob): Promise<ImageType | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") {
    return { contentType: "image/webp", ext: "webp" };
  }
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { contentType: "image/jpeg", ext: "jpg" };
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
