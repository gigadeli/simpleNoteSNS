"use client";
/**
 * 投稿画面。
 * - 残り文字数を書記素で数えて表示(API と同じ countGraphemes を使うので判定がずれない)
 * - Ctrl+Enter(Mac は ⌘+Enter)でも投稿できる
 */
import { countGraphemes, MAX_POST_LENGTH } from "@app/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { errorCode } from "@/lib/fetcher";
import { useCreatePost } from "@/lib/posts";

export default function PostPage() {
  const router = useRouter();
  const createPost = useCreatePost();
  const [body, setBody] = useState("");

  const remaining = MAX_POST_LENGTH - countGraphemes(body.trim());
  const canSubmit = body.trim().length > 0 && remaining >= 0 && !createPost.isPending;

  const submit = () => {
    if (!canSubmit) return;
    createPost.mutate(body, {
      onSuccess: () => router.push("/"),
    });
  };

  return (
    <main className="mx-auto max-w-xl p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="rounded-lg border border-neutral-200 bg-white p-4"
      >
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit();
          }}
          placeholder="いまなにしてる？"
          rows={5}
          // biome-ignore lint/a11y/noAutofocus: 投稿画面を開いたらすぐ入力できるようにする
          autoFocus
          className="w-full resize-none text-base outline-none"
        />

        <div className="mt-2 flex items-center justify-between border-t border-neutral-100 pt-3">
          <Link href="/" className="text-sm text-neutral-500 hover:underline">
            キャンセル
          </Link>
          <div className="flex items-center gap-3">
            <span
              className={`text-sm tabular-nums ${remaining < 0 ? "font-bold text-red-600" : remaining <= 20 ? "text-amber-600" : "text-neutral-400"}`}
            >
              {remaining}
            </span>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-full bg-sky-500 px-5 py-1.5 font-bold text-white disabled:opacity-40"
            >
              {createPost.isPending ? "投稿中…" : "投稿する"}
            </button>
          </div>
        </div>

        {createPost.error && (
          <p className="mt-2 text-sm text-red-600">
            {errorCode(createPost.error) === "banned"
              ? "このアカウントは投稿できません"
              : "投稿に失敗しました。時間をおいて再度お試しください"}
          </p>
        )}
      </form>
    </main>
  );
}
