/**
 * POST /api/posts のリクエスト(multipart/form-data)のスキーマ。
 *
 * フォームの項目:
 *   body      … 本文(画像があれば空でもよい)
 *   images[]  … 画像ファイル(0〜2枚)
 *
 * 名前の末尾の [] : Hono のフォーム解析は、キーが [] で終わると1件でも配列にしてくれる。
 * [] がないと「1件なら値そのもの、2件なら配列」になり、扱いが面倒になる。
 *
 * 画像の幅と高さはブラウザから受け取らず、サーバーがファイルの中身から読む(lib/image.ts の inspectImage)。
 * 以前は dims[] で受け取っていたが、申告を信じると極端に大きな画像を置けてしまうためやめた。
 */
import { MAX_IMAGE_BYTES, MAX_IMAGES_PER_POST, postBodySchema } from "@app/shared";
import { z } from "zod";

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
  })
  .refine((v) => v.body.length > 0 || v["images[]"].length > 0, {
    message: "本文か画像のどちらかが必要です",
    path: ["body"],
  });
