"use client";
/**
 * 投稿の画像表示と、クリックで拡大するライトボックス。
 *
 * - 1枚: 元の縦横比で表示(縦長すぎる画像は高さを制限して切り取る)
 * - 2枚: 正方形に切り取って横に並べる
 * - width / height 属性を付けておくと、画像が読み込まれる前から表示領域が確保され、
 *   読み込み後にレイアウトがガタッとずれる(CLS)のを防げる
 * - loading="lazy": 画面に近づくまで読み込まない(通信量と R2 の読み取り回数の節約)
 *
 * ライトボックスは HTML 標準の <dialog> を使う。showModal() で開くと、
 * 背景の操作を止める・Esc で閉じる・フォーカスを閉じ込める、をブラウザがやってくれる。
 * タッチ操作では Esc が押せないので、右上に「閉じる」ボタンも置く(開いたときのフォーカス先にもなる)。
 */
import type { Post } from "@app/shared";
import { useRef, useState } from "react";

export function PostImages({ images }: { images: Post["images"] }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  if (images.length === 0) return null;
  const single = images.length === 1;
  const opened = openIndex === null ? null : images[openIndex];

  const open = (i: number) => {
    setOpenIndex(i);
    dialogRef.current?.showModal();
  };

  return (
    <>
      <div className={`mt-2 grid gap-1 ${single ? "grid-cols-1" : "grid-cols-2"}`}>
        {images.map((img, i) => (
          <button
            key={img.url}
            type="button"
            onClick={() => open(i)}
            className="overflow-hidden rounded-lg border border-neutral-200"
            aria-label={`画像 ${i + 1} を拡大`}
          >
            {/* biome-ignore lint/performance/noImgElement: static export では next/image の最適化が使えないため */}
            <img
              src={img.url}
              alt=""
              width={img.width}
              height={img.height}
              loading="lazy"
              decoding="async"
              className={
                single ? "max-h-[480px] w-full object-cover" : "aspect-square w-full object-cover"
              }
            />
          </button>
        ))}
      </div>

      {/* biome-ignore lint/a11y/useKeyWithClickEvents: キーボードでは Esc で閉じられる(dialog の標準動作) */}
      <dialog
        ref={dialogRef}
        onClose={() => setOpenIndex(null)}
        // 画像の外側(背景)をクリックしたら閉じる
        onClick={(e) => {
          if (e.target === e.currentTarget) dialogRef.current?.close();
        }}
        className="m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-black/80"
      >
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          className="fixed top-3 right-3 rounded-full bg-black/70 px-4 py-2 text-sm font-bold text-white hover:bg-black"
        >
          閉じる
        </button>
        {opened && (
          // biome-ignore lint/performance/noImgElement: 同上
          <img
            src={opened.url}
            alt=""
            width={opened.width}
            height={opened.height}
            className="max-h-[90dvh] max-w-[95vw] object-contain"
          />
        )}
      </dialog>
    </>
  );
}
