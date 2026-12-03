/**
 * POST /api/posts のリクエスト(multipart/form-data)のスキーマ。
 *
 * フォームの項目:
 *   body      … 本文(画像があれば空でもよい)
 *   images[]  … 画像ファイル(0〜2枚)
 *   dims[]    … 各画像の「幅x高さ」(例: "1200x900")。images[] と同じ順番・同じ数
 *
 * 名前の末尾の [] : Hono のフォーム解析は、キーが [] で終わると1件でも配列にしてくれる。
 * [] がないと「1件なら値そのもの、2件なら配列」になり、扱いが面倒になる。
 *
 * 幅と高さはブラウザから受け取る(画像を縮小したのはブラウザなので、正確に分かっている)。
 * 改ざんされても、表示の縦横比がずれるだけで害はない。
 */
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_POST, postBodySchema } from "@app/shared";
import { z } from "zod";

const dimsSchema = z
  .string()
  .regex(/^\d{1,5}x\d{1,5}$/, { message: "画像サイズの形式が正しくありません" })
  .transform((s) => {
    const [width = 0, height = 0] = s.split("x").map(Number);
    return { width, height };
  })
  .refine((d) => d.width >= 1 && d.height >= 1 && d.width <= 4096 && d.height <= 4096, {
    message: "画像サイズが範囲外です",
  });

export const createPostFormSchema = z
  .object({
    body: postBodySchema.default(""),
    "images[]": z
      .array(
        z.instanceof(File).refine((f) => f.size <= MAX_IMAGE_BYTES, {
          message: `画像は1枚 ${MAX_IMAGE_BYTES / 1024 / 1024}MB までです`,
        }),
      )
      .max(MAX_IMAGES_PER_POST, { message: `画像は ${MAX_IMAGES_PER_POST} 枚までです` })
      .default([]),
    "dims[]": z.array(dimsSchema).default([]),
  })
  .refine((v) => v.body.length > 0 || v["images[]"].length > 0, {
    message: "本文か画像のどちらかが必要です",
    path: ["body"],
  })
  .refine((v) => v["dims[]"].length === v["images[]"].length, {
    message: "画像とサイズの数が合いません",
    path: ["dims[]"],
  });
