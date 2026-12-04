"use client";
/**
 * 投稿ダイアログ(右下の「＋」で開く)。
 * - 残り文字数を書記素で数えて表示(API と同じ countGraphemes を使うので判定がずれない)
 * - 画像は2枚まで。選んだ時点でブラウザ内で縮小・WebP 化し、プレビューを出す
 * - Ctrl+Enter(Mac は ⌘+Enter)でも投稿できる
 * - 送信中は画面全体にローディング表示を出し、ほかの操作(二重投稿・画像の削除など)をできなくする
 *
 * HTML の <dialog> を showModal() で開く。ブラウザが次のことをしてくれる:
 *   - ダイアログの外を操作できなくする(inert)、Tab キーのフォーカスもダイアログの中だけを回る
 *   - Esc キーで閉じる(cancel イベント)、::backdrop で後ろを暗くする
 *   - ほかの要素より必ず上に出る(top layer。z-index の競争がない)
 *
 * 閉じても書きかけの本文と画像は残す。うっかり閉じても、もう一度開けば続きから書ける。
 * 消すのは投稿に成功したときだけ。
 */
import { countGraphemes, MAX_IMAGES_PER_POST, MAX_POST_LENGTH } from "@app/shared";
import { useEffect, useRef, useState } from "react";
import { GenkoMeter } from "@/components/genko-meter";
import { LoadingOverlay } from "@/components/loading-overlay";
import { errorMessage } from "@/lib/fetcher";
import { type ResizedImage, resizeImage } from "@/lib/image-resize";
import { useCreatePost } from "@/lib/posts";

export function PostDialog({
  open,
  onClose,
  onPosted,
}: {
  open: boolean;
  onClose: () => void;
  onPosted: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const createPost = useCreatePost();
  const [body, setBody] = useState("");
  const [images, setImages] = useState<ResizedImage[]>([]);
  const [processing, setProcessing] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  // open の値に合わせて、ダイアログを開く・閉じる
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      textareaRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // ページを離れるときに、プレビュー用の URL を解放する(メモリリーク防止)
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
  const sending = createPost.isPending;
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
    createPost.mutate(
      { body, images },
      {
        onSuccess: () => {
          for (const img of images) URL.revokeObjectURL(img.previewUrl);
          setBody("");
          setImages([]);
          setImageError(null);
          createPost.reset();
          onPosted();
        },
      },
    );
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 外側を押して閉じるのはマウス・タッチ用の近道。キーボードでは Esc(onCancel)と「閉じる」ボタンで閉じられる
    <dialog
      ref={dialogRef}
      aria-labelledby="post-dialog-title"
      // Esc キー: 送信中は閉じさせない。それ以外は親に「閉じた」と伝える(open を false にしてもらう)
      onCancel={(e) => {
        e.preventDefault();
        if (!sending) onClose();
      }}
      // 後ろの暗い部分(::backdrop)を押したとき。クリックの対象が <dialog> 自身なら外側
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
      // 小さい画面では上寄せにして、キーボードが出ても入力欄が隠れないようにする
      className="mx-auto mt-[8vh] w-[calc(100%-2rem)] max-w-xl rounded border border-ink bg-white p-0 text-ink backdrop:bg-ink/40"
    >
      {/* 送信中の表示はダイアログの中に出す(ダイアログの外は top layer の下になり、見えないため) */}
      {sending && <LoadingOverlay label="投稿中…" container={dialogRef.current} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="p-4"
      >
        <div className="mb-2 flex items-center justify-between">
          <h2 id="post-dialog-title" className="font-bold">
            投稿する
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 min-h-8 px-2 text-sm text-ink-muted hover:text-ink hover:underline"
          >
            閉じる
          </button>
        </div>

        <textarea
          ref={textareaRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
          }}
          placeholder="いまなにしてる？"
          aria-label="投稿の本文"
          rows={5}
          className="w-full resize-none rounded border border-rule-strong p-3 font-mincho text-base leading-[1.8] text-ink placeholder:text-ink-muted focus:border-sky-700 focus:ring-2 focus:ring-sky-700/20 focus:outline-none"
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

        {/* 字数: 200 マスの原稿用紙と「残り N 字」。読み上げは数字のほうで伝える */}
        <div className="mt-3 flex items-end gap-4">
          <GenkoMeter used={MAX_POST_LENGTH - remaining} />
          <p
            aria-live="polite"
            className={`shrink-0 text-sm tabular-nums ${remaining < 0 ? "font-bold text-shu" : remaining <= 20 ? "font-bold text-ink" : "text-ink-muted"}`}
          >
            {remaining < 0 ? `${-remaining} 字超過` : `残り ${remaining} 字`}
          </p>
        </div>

        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={images.length >= MAX_IMAGES_PER_POST || processing}
            className="rounded border border-ink px-3 py-1 text-sm hover:bg-rule/25 disabled:opacity-40"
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
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded bg-sky-700 px-5 py-1.5 font-bold text-white hover:bg-sky-800 disabled:opacity-40"
          >
            {sending ? "投稿中…" : "投稿する"}
          </button>
        </div>

        {imageError && <p className="mt-2 text-sm text-shu">{imageError}</p>}
        {createPost.error && (
          <p className="mt-2 text-sm text-shu">{errorMessage(createPost.error, "投稿")}</p>
        )}
      </form>
    </dialog>
  );
}
