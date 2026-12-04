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
import { UserLink } from "./user-link";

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
    // 箱で囲まず、左の線と字下げで「この投稿へのコメント」だと示す
    <div className="mt-2 border-l-2 border-rule pl-3 text-sm">
      {status === "pending" && <p className="text-ink-muted">読み込み中…</p>}
      {status === "error" && <p className="text-shu">コメントを読み込めませんでした</p>}

      {comments.length > 0 && (
        <ul className="space-y-2">
          {comments.map((c) => (
            <li key={c.id}>
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <UserLink user={c.author} />
                <span className="ml-auto tabular-nums">
                  <RelativeTime ms={c.createdAt} />
                </span>
                {session.user?.id === c.author.id && (
                  <button
                    type="button"
                    className="-my-1 -mr-2 inline-flex min-h-8 items-center px-2 hover:text-shu"
                    onClick={() => {
                      if (confirm("このコメントを削除しますか？")) deleteComment.mutate(c.id);
                    }}
                  >
                    削除
                  </button>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words font-mincho leading-[1.8] text-ink">
                {c.body}
              </p>
            </li>
          ))}
        </ul>
      )}
      {status === "success" && comments.length === 0 && (
        <p className="text-ink-muted">まだコメントはありません</p>
      )}
      {hasNextPage && (
        <button
          type="button"
          onClick={() => fetchNextPage()}
          disabled={isFetchingNextPage}
          className="mt-2 font-bold text-ink underline underline-offset-2 hover:no-underline"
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
          className="min-w-0 flex-1 rounded border border-rule-strong bg-white px-3 py-1.5 outline-none focus:border-sky-700 focus:ring-2 focus:ring-sky-700/20"
        />
        <span
          className={`text-xs tabular-nums ${remaining < 0 ? "font-bold text-shu" : "text-ink-muted"}`}
        >
          {remaining}
        </span>
        <button
          type="submit"
          disabled={!canSubmit}
          className="rounded bg-sky-700 px-3 py-1.5 font-bold text-white hover:bg-sky-800 disabled:opacity-40"
        >
          送信
        </button>
      </form>
      {createComment.error && (
        <p className="mt-1 text-xs text-shu">{errorMessage(createComment.error, "コメント")}</p>
      )}
    </div>
  );
}
