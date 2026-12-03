"use client";
/**
 * コメント欄(投稿カードの下に開く)。
 * - 開いたときに初めて取得する(useComments の enabled)
 * - 古い順に20件ずつ。続きは「さらに表示」ボタンで読む
 */
import { countGraphemes, MAX_COMMENT_LENGTH } from "@app/shared";
import { useState } from "react";
import { useComments, useCreateComment, useDeleteComment } from "@/lib/comments";
import { errorCode } from "@/lib/fetcher";
import { RelativeTime } from "./relative-time";
import { useSession } from "./session-provider";

export function CommentSection({ postId }: { postId: string }) {
  const session = useSession();
  const { data, status, hasNextPage, fetchNextPage, isFetchingNextPage } = useComments(
    postId,
    true,
  );
  const createComment = useCreateComment(postId);
  const deleteComment = useDeleteComment(postId);
  const [body, setBody] = useState("");

  const remaining = MAX_COMMENT_LENGTH - countGraphemes(body.trim());
  const canSubmit =
    session.status === "ready" &&
    body.trim().length > 0 &&
    remaining >= 0 &&
    !createComment.isPending;

  const submit = () => {
    if (!canSubmit) return;
    createComment.mutate(body, { onSuccess: () => setBody("") });
  };

  const comments = data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="mt-2 rounded-lg bg-neutral-50 p-3 text-sm">
      {status === "pending" && <p className="text-neutral-400">読み込み中…</p>}
      {status === "error" && <p className="text-red-600">コメントを読み込めませんでした</p>}

      {comments.length > 0 && (
        <ul className="space-y-2">
          {comments.map((c) => (
            <li key={c.id}>
              <div className="flex items-center gap-2 text-xs text-neutral-500">
                <span className="font-bold text-neutral-700">{c.author.name}</span>
                <RelativeTime ms={c.createdAt} />
                {session.user?.id === c.author.id && (
                  <button
                    type="button"
                    className="ml-auto hover:text-red-600"
                    onClick={() => {
                      if (confirm("このコメントを削除しますか？")) deleteComment.mutate(c.id);
                    }}
                  >
                    削除
                  </button>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      {status === "success" && comments.length === 0 && (
        <p className="text-neutral-400">まだコメントはありません</p>
      )}
      {hasNextPage && (
        <button
          type="button"
          onClick={() => fetchNextPage()}
          disabled={isFetchingNextPage}
          className="mt-2 text-sky-600 hover:underline"
        >
          {isFetchingNextPage ? "読み込み中…" : "さらに表示"}
        </button>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="mt-3 flex items-center gap-2"
      >
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="コメントを書く…"
          aria-label="コメント"
          className="min-w-0 flex-1 rounded-full border border-neutral-300 bg-white px-3 py-1.5 outline-none focus:border-sky-400"
        />
        <span
          className={`text-xs tabular-nums ${remaining < 0 ? "font-bold text-red-600" : "text-neutral-400"}`}
        >
          {remaining}
        </span>
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-full bg-sky-500 px-3 py-1.5 font-bold text-white disabled:opacity-40"
        >
          送信
        </button>
      </form>
      {createComment.error && (
        <p className="mt-1 text-xs text-red-600">
          {errorCode(createComment.error) === "banned"
            ? "このアカウントはコメントできません"
            : "コメントできませんでした"}
        </p>
      )}
    </div>
  );
}
