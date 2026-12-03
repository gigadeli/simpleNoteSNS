"use client";
/**
 * 投稿画面。
 * - 残り文字数を書記素で数えて表示(API と同じ countGraphemes を使うので判定がずれない)
 * - 画像は2枚まで。選んだ時点でブラウザ内で縮小・WebP 化し、プレビューを出す
 * - Ctrl+Enter(Mac は ⌘+Enter)でも投稿できる
 * - 送信中は画面全体にローディング表示を出し、ほかの操作(二重投稿・画像の削除など)をできなくする
 */
import { countGraphemes, MAX_IMAGES_PER_POST, MAX_POST_LENGTH } from "@app/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LoadingOverlay } from "@/components/loading-overlay";
import { errorMessage } from "@/lib/fetcher";
import { type ResizedImage, resizeImage } from "@/lib/image-resize";
import { useCreatePost } from "@/lib/posts";

export default function PostPage() {
  const router = useRouter();
  const createPost = useCreatePost();
  const [body, setBody] = useState("");
  const [images, setImages] = useState<ResizedImage[]>([]);
  const [processing, setProcessing] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 画面を離れるときに、プレビュー用の URL を解放する(メモリリーク防止)
  const imagesRef = useRef(images);
  imagesRef.current = images;
  useEffect(
    () => () => {
      for (const img of imagesRef.current) URL.revokeObjectURL(img.previewUrl);
    },
    [],
  );

  const remaining = MAX_POST_LENGTH - countGraphemes(body.trim());
  const hasContent = body.trim().length > 0 || images.length > 0;
  // 成功したあとも、タイムラインへ移るまでは表示を続ける(その間に二重投稿されないように)
  const sending = createPost.isPending || createPost.isSuccess;
  const canSubmit = hasContent && remaining >= 0 && !processing && !sending;

  const addImages = async (files: FileList | null) => {
    if (!files) return;
    setImageError(null);
    const slots = MAX_IMAGES_PER_POST - images.length;
    const picked = Array.from(files).slice(0, slots);
    if (files.length > slots) setImageError(`画像は${MAX_IMAGES_PER_POST}枚までです`);

    setProcessing(true);
    try {
      for (const file of picked) {
        const resized = await resizeImage(file);
        setImages((prev) => [...prev, resized]);
      }
    } catch (e) {
      setImageError(e instanceof Error ? e.message : String(e));
    } finally {
      setProcessing(false);
      // 同じファイルをもう一度選んでも onChange が発火するように、選択状態を空にする
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const removeImage = (index: number) => {
    setImages((prev) => {
      const target = prev[index];
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  };

  const submit = () => {
    if (!canSubmit) return;
    createPost.mutate({ body, images }, { onSuccess: () => router.push("/") });
  };

  return (
    <main className="mx-auto max-w-xl p-4">
      {sending && <LoadingOverlay label="投稿中…" />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        // 入力欄そのものは枠を持たないので、フォーカス中はフォーム全体の枠で示す
        className="rounded border border-neutral-300 p-4 focus-within:border-sky-700 focus-within:ring-2 focus-within:ring-sky-700/20"
      >
        <h1 className="sr-only">投稿する</h1>
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
          }}
          placeholder="いまなにしてる？"
          aria-label="投稿の本文"
          rows={5}
          // biome-ignore lint/a11y/noAutofocus: 投稿画面を開いたらすぐ入力できるようにする
          autoFocus
          // unslop-anything-ignore focus-removed -- フォーカスはフォームの focus-within で示している
          className="w-full resize-none text-base leading-relaxed outline-none"
        />

        {images.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {images.map((img, i) => (
              <div key={img.previewUrl} className="relative">
                {/* biome-ignore lint/performance/noImgElement: static export では next/image の最適化が使えないため */}
                <img
                  src={img.previewUrl}
                  alt={`添付画像 ${i + 1}`}
                  className="aspect-square w-full rounded object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeImage(i)}
                  aria-label={`画像 ${i + 1} を削除`}
                  className="absolute top-1 right-1 h-7 w-7 rounded bg-black/70 text-white hover:bg-black/80"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-2 flex items-center justify-between border-t border-neutral-200 pt-3">
          <div className="flex items-center gap-3">
            <Link href="/" className="text-sm text-neutral-600 hover:underline">
              キャンセル
            </Link>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={images.length >= MAX_IMAGES_PER_POST || processing}
              className="rounded border border-neutral-950 px-3 py-1 text-sm hover:bg-neutral-100 disabled:opacity-40"
            >
              {processing ? "画像を処理中…" : `画像 (${images.length}/${MAX_IMAGES_PER_POST})`}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => addImages(e.target.files)}
            />
          </div>
          <div className="flex items-center gap-3">
            <span
              // 残りが少ないときも色を増やさず、太字で知らせる(0 未満は赤)
              className={`font-mono text-sm tabular-nums ${remaining < 0 ? "font-bold text-red-700" : remaining <= 20 ? "font-bold text-neutral-950" : "text-neutral-600"}`}
            >
              {remaining}
            </span>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded bg-sky-700 px-5 py-1.5 font-bold text-white hover:bg-sky-800 disabled:opacity-40"
            >
              {sending ? "投稿中…" : "投稿する"}
            </button>
          </div>
        </div>

        {imageError && <p className="mt-2 text-sm text-red-700">{imageError}</p>}
        {createPost.error && (
          <p className="mt-2 text-sm text-red-700">{errorMessage(createPost.error, "投稿")}</p>
        )}
      </form>
    </main>
  );
}
