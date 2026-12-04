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
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium ${
              mine ? "bg-black text-white" : "bg-neutral-100 text-black hover:bg-neutral-200"
            }`}
          >
            <span>{emoji}</span>
            <span className="tabular-nums">{post.reactionCounts[emoji]}</span>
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
            className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-black"
          >
            ＋
          </button>
          {pickerOpen && (
            // 一覧より上に浮くので、黒い面にして白い地から切り離す
            <div className="absolute bottom-full left-0 z-20 mb-2 flex gap-0.5 rounded-full bg-black p-1">
              {REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    press(emoji);
                    setPickerOpen(false);
                  }}
                  aria-label={emoji}
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-xl hover:bg-white/20 focus-visible:outline-white ${
                    post.myReactions.includes(emoji) ? "bg-white/30" : ""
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
