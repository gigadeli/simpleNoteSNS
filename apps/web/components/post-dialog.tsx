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
import { LoadingOverlay } from "@/components/loading-overlay";
import { errorMessage } from "@/lib/fetcher";
import { type ResizedImage, resizeImage } from "@/lib/image-resize";
import { useCreatePost } from "@/lib/posts";
import { useSession } from "./session-provider";
import { UserGlyph } from "./user-glyph";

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
  const session = useSession();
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
      // ページより上に浮くものなので影を付ける。後ろは暗くぼかして、手前の白い面に目を集める
      className="mx-auto mt-[8vh] w-[calc(100%-2rem)] max-w-xl rounded-2xl bg-white p-0 text-black shadow-[0_24px_60px_-12px_rgba(0,0,0,0.5)] backdrop:bg-black/50 backdrop:backdrop-blur-sm"
    >
      {/* 送信中の表示はダイアログの中に出す(ダイアログの外は top layer の下になり、見えないため) */}
      {sending && <LoadingOverlay label="投稿中…" container={dialogRef.current} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="group p-5"
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 id="post-dialog-title" className="text-lg font-black tracking-tight">
            投稿する
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 min-h-8 rounded-full px-3 text-sm text-neutral-500 hover:bg-neutral-100 hover:text-black"
          >
            閉じる
          </button>
        </div>

        {/* 自分の印の横に書く。誰として投稿するのかが分かる */}
        <div className="flex gap-3">
          {session.user && <UserGlyph id={session.user.id} />}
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
            // 枠は付けず、下の進み具合の線で入力欄の範囲を示す。フォーカス中はその線の地が neutral-500 になる(白地で 4.7:1。フォーカスの合図に要る 3:1 を超える)
            className="min-h-32 w-full resize-none bg-transparent pt-1.5 text-lg leading-8 font-medium placeholder:text-neutral-400 focus-visible:outline-none"
          />
        </div>

        {/* 字数の進み具合。上限に近づくと太く、超えると赤になる。数字は右下の「残り」で読み上げる */}
        <div
          aria-hidden="true"
          className="mt-3 h-1 overflow-hidden rounded-full bg-neutral-100 group-has-[textarea:focus-visible]:bg-neutral-500"
        >
          <div
            className={`h-full rounded-full motion-safe:transition-[width] ${remaining < 0 ? "bg-red-700" : "bg-black"}`}
            style={{
              width: `${Math.min(100, ((MAX_POST_LENGTH - remaining) / MAX_POST_LENGTH) * 100)}%`,
            }}
          />
        </div>

        {images.length > 0 && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            {images.map((img, i) => (
              <div key={img.previewUrl} className="relative">
                {/* biome-ignore lint/performance/noImgElement: static export では next/image の最適化が使えないため */}
                <img
                  src={img.previewUrl}
                  alt={`添付画像 ${i + 1}`}
                  className="aspect-square w-full rounded-xl object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeImage(i)}
                  aria-label={`画像 ${i + 1} を削除`}
                  className="absolute top-1 right-1 h-7 w-7 rounded-full bg-black/70 text-white hover:bg-black/80"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={images.length >= MAX_IMAGES_PER_POST || processing}
            className="rounded-full border border-neutral-300 px-4 py-1.5 text-sm font-medium hover:border-black disabled:opacity-40"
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
          <div className="flex items-center gap-3">
            <span
              // 残りが少ないときも色を増やさず、太字で知らせる(0 未満は赤)
              className={`text-sm tabular-nums ${remaining < 0 ? "font-bold text-red-700" : remaining <= 20 ? "font-bold text-black" : "text-neutral-500"}`}
            >
              残り {remaining}
            </span>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-full bg-black px-6 py-2 font-bold text-white hover:bg-neutral-800 disabled:bg-neutral-300"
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
    </dialog>
  );
}
