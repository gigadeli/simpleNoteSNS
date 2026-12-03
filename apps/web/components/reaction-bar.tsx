"use client";
/**
 * リアクションの表示と付け外し。
 * - 付いているリアクションを「絵文字 + 数」で並べる。自分が付けたものは色を変える
 * - 「＋」で6種類の絵文字を出し、選ぶと付ける(付いていれば外す)
 * - 絵文字の一覧は Esc キー・一覧の外側のクリックで閉じる。Esc のときは「＋」にフォーカスを戻す
 */
import { REACTIONS, type Reaction } from "@app/shared";
import { useEffect, useRef, useState } from "react";
import type { Post } from "@/lib/posts";
import { useToggleReaction } from "@/lib/reactions";

export function ReactionBar({ post, canReact }: { post: Post; canReact: boolean }) {
  const toggle = useToggleReaction(post);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // 開いている間だけ、Esc と外側のクリックを見張る
  useEffect(() => {
    if (!pickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPickerOpen(false);
      toggleRef.current?.focus();
    };
    const onPointer = (e: PointerEvent) => {
      if (!pickerRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [pickerOpen]);

  // 表示順は REACTIONS の定義順にそろえる(数が変わるたびに並びが動かないように)
  const shown = REACTIONS.filter((e) => (post.reactionCounts[e] ?? 0) > 0);

  const press = (emoji: Reaction) => {
    if (!canReact) return;
    toggle.mutate({ emoji, on: !post.myReactions.includes(emoji) });
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {shown.map((emoji) => {
        const mine = post.myReactions.includes(emoji);
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => press(emoji)}
            disabled={!canReact}
            aria-pressed={mine}
            aria-label={`${emoji} ${post.reactionCounts[emoji]}件${mine ? "(リアクション済み)" : ""}`}
            // 自分が付けたものは黒地に白(色だけに頼らず、地の濃さで区別する)
            className={`flex items-center gap-1 rounded border px-2 py-0.5 text-sm ${
              mine
                ? "border-neutral-950 bg-neutral-950 text-white"
                : "border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-100"
            }`}
          >
            <span>{emoji}</span>
            <span className="font-mono tabular-nums">{post.reactionCounts[emoji]}</span>
          </button>
        );
      })}

      {canReact && (
        <div ref={pickerRef} className="relative">
          <button
            ref={toggleRef}
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            aria-expanded={pickerOpen}
            aria-label="リアクションを付ける"
            className="rounded border border-dashed border-neutral-400 px-2 py-0.5 text-sm text-neutral-600 hover:bg-neutral-100"
          >
            ＋
          </button>
          {pickerOpen && (
            <div className="absolute bottom-full left-0 z-20 mb-1 flex gap-1 rounded border border-neutral-950 bg-white px-1 py-1">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    press(emoji);
                    setPickerOpen(false);
                  }}
                  aria-label={emoji}
                  className={`rounded px-1 text-xl hover:bg-neutral-100 ${
                    post.myReactions.includes(emoji) ? "bg-neutral-200" : ""
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
