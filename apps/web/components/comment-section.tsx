"use client";
/**
 * コメント欄(投稿カードの下に開く)。
 * - 開いたときに初めて取得する(useComments の enabled)
 * - 古い順に20件ずつ。続きは「さらに表示」ボタンで読む
 */
import { countGraphemes, MAX_COMMENT_LENGTH } from "@app/shared";
import { useState } from "react";
import { useComments, useCreateComment, useDeleteComment } from "@/lib/comments";
import { errorMessage } from "@/lib/fetcher";
import { RelativeTime } from "./relative-time";
import { useSession } from "./session-provider";
import { UserGlyph } from "./user-glyph";
import { UserLink } from "./user-link";

export function CommentSection({ postId }: { postId: string }) {
  const session = useSession();
  const { data, status, refetch, isRefetching, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useComments(postId, true);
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
    // 薄い灰色の箱で囲み、「この投稿へのコメント」だと示す
    <div className="mt-3 rounded-xl bg-neutral-50 p-3 text-sm">
      {status === "pending" && <p className="text-neutral-500">読み込み中…</p>}
      {/* 最初の読み込みの失敗なら読み直し、「さらに表示」の失敗なら続きを読み直す */}
      {status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-red-700">コメントを読み込めませんでした</p>
          <button
            type="button"
            onClick={() => (data ? fetchNextPage() : refetch())}
            disabled={data ? isFetchingNextPage : isRefetching}
            className="rounded-full border border-black bg-white px-3 py-1 text-xs font-bold text-black hover:bg-neutral-100 disabled:opacity-40"
          >
            {(data ? isFetchingNextPage : isRefetching) ? "読み込み中…" : "もう一度読み込む"}
          </button>
        </div>
      )}

      {comments.length > 0 && (
        <ul className="space-y-3">
          {comments.map((c) => (
            <li key={c.id}>
              <div className="flex items-center gap-2 text-xs text-neutral-500">
                <UserGlyph id={c.author.id} size={20} />
                <UserLink user={c.author} />
                <span className="tabular-nums">
                  <RelativeTime ms={c.createdAt} />
                </span>
                {session.user?.id === c.author.id && (
                  <button
                    type="button"
                    className="-my-1 -mr-2 ml-auto inline-flex min-h-8 items-center px-2 hover:text-red-700"
                    onClick={() => {
                      if (confirm("このコメントを削除しますか？")) deleteComment.mutate(c.id);
                    }}
                  >
                    削除
                  </button>
                )}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words pl-7 text-black">{c.body}</p>
            </li>
          ))}
        </ul>
      )}
      {status === "success" && comments.length === 0 && (
        <p className="text-neutral-500">まだコメントはありません</p>
      )}
      {hasNextPage && (
        <button
          type="button"
          onClick={() => fetchNextPage()}
          disabled={isFetchingNextPage}
          className="mt-2 font-bold text-black underline underline-offset-2 hover:no-underline"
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
          className="min-w-0 flex-1 rounded-full border border-neutral-200 bg-white px-4 py-1.5 focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
        />
        <span
          className={`text-xs tabular-nums ${remaining < 0 ? "font-bold text-red-700" : "text-neutral-500"}`}
        >
          {remaining}
        </span>
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded-full bg-black px-4 py-1.5 font-bold text-white hover:bg-neutral-800 disabled:bg-neutral-300"
        >
          送信
        </button>
      </form>
      {createComment.error && (
        <p className="mt-1 text-xs text-red-700">{errorMessage(createComment.error, "コメント")}</p>
      )}
    </div>
  );
}
