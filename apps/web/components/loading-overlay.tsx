"use client";
/**
 * 画面全体を覆うローディング表示。表示中は、ほかの操作ができない。
 *
 *   {isPending && <LoadingOverlay label="投稿中…" />}
 *
 * - マウス・タッチ: 半透明の板を画面いっぱいに重ねて、下の要素に届かないようにする
 * - キーボード: 板を重ねても Tab キーで下のボタンに移れてしまうので、
 *   body 直下のほかの要素に inert 属性を付ける(フォーカスもクリックも受け付けなくなる)
 * - 表示は createPortal で body の直下に出す。ページのどこに書いても画面全体を覆える
 *
 * Turnstile のチェックボックスは、送信の処理中に body の直下へ追加される(z-50)。
 * その枠(data-turnstile の付いた要素)には inert を付けず、板は z-40 にしているので、
 * チェックボックスが出たときはその上に出て押せる。
 *
 * container: モーダルの <dialog> の中で使うときに渡す。<dialog> は top layer という
 * ほかの要素より必ず上の層に出るので、body に置いた板はその下に隠れてしまう。
 * そこで板を <dialog> の中に置き、inert も <dialog> の中の要素にだけ付ける
 * (ダイアログの外は、ブラウザがすでに操作できなくしている)。
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export function LoadingOverlay({
  label,
  container,
}: {
  label: string;
  container?: HTMLElement | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // createPortal には document.body が要る。サーバー側(静的書き出し)では描かない
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!mounted) return;
    // 押しかけのボタンなどからフォーカスを外す(Enter キーの連打で二重送信しないように)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

    const changed: HTMLElement[] = [];
    const root = container ?? document.body;
    for (const el of Array.from(root.children)) {
      if (!(el instanceof HTMLElement) || el === ref.current || el.inert) continue;
      if (el.dataset.turnstile !== undefined) continue;
      el.inert = true;
      changed.push(el);
    }
    // 消えるときに、自分が付けた inert だけを外す
    return () => {
      for (const el of changed) el.inert = false;
    };
  }, [mounted, container]);

  if (!mounted) return null;
  return createPortal(
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-white/80 backdrop-blur-md"
    >
      <span
        aria-hidden="true"
        className="h-10 w-10 motion-safe:animate-spin rounded-full border-4 border-neutral-200 border-t-black"
      />
      <span className="text-sm font-bold text-black">{label}</span>
    </div>,
    container ?? document.body,
  );
}
