/**
 * ブラウザ側での画像の縮小と変換。
 *
 * サーバー(Worker)ではなくブラウザでやる理由:
 *   - Workers 無料プランの CPU 時間は1リクエスト10ms。画像の変換には到底足りない
 *   - 送る前に小さくすれば、アップロードが速く、R2 の容量も節約できる
 *
 * 処理の流れ:
 *   File → createImageBitmap(デコード)→ canvas に縮小して描く → toBlob で WebP に圧縮
 *
 * 副次的な効果(プライバシー):
 *   canvas に描き直すと、元のファイルに入っていた EXIF(撮影場所の GPS 座標、
 *   カメラの機種など)はすべて消える。スマホの写真をそのまま公開すると
 *   自宅の位置が分かってしまうことがあるので、これは大事。
 *
 * 向き(Orientation):
 *   スマホの写真は「横向きに保存して、EXIF で90度回転を指示する」ことがある。
 *   createImageBitmap は既定で EXIF の向きを反映してから画素を返すので、そのまま描けば正しい向きになる。
 */
import { IMAGE_MAX_EDGE, MAX_IMAGE_BYTES } from "@app/shared";

export type ResizedImage = {
  file: File;
  width: number;
  height: number;
  /** プレビュー用の URL(使い終わったら URL.revokeObjectURL で解放する) */
  previewUrl: string;
};

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function resizeImage(source: File): Promise<ResizedImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    // ブラウザが読めない形式(例: Chrome での HEIC)
    throw new Error("この画像は読み込めませんでした（JPEG・PNG・WebP などを選んでください）");
  }

  // 長辺が IMAGE_MAX_EDGE(1600px)を超えるときだけ縮小する(拡大はしない)
  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas が使えません");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close(); // デコードした画像のメモリを解放

  // WebP で圧縮。サイズの上限を超えたら画質を下げてやり直す。
  // Safari など WebP で書き出せないブラウザは、黙って PNG を返してくる → JPEG にする
  let blob: Blob | null = null;
  for (const quality of [0.8, 0.65, 0.5]) {
    blob = await toBlob(canvas, "image/webp", quality);
    if (blob?.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", quality);
    if (blob && blob.size <= MAX_IMAGE_BYTES) break;
  }
  if (!blob || blob.size > MAX_IMAGE_BYTES) {
    throw new Error("画像を十分に小さくできませんでした");
  }

  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  const file = new File([blob], `image.${ext}`, { type: blob.type });
  return { file, width, height, previewUrl: URL.createObjectURL(file) };
}
