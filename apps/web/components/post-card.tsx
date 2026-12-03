"use client";
import type { Post } from "@app/shared";
import { useState } from "react";
import { useDeletePost } from "@/lib/posts";
import { CommentSection } from "./comment-section";
import { PostImages } from "./post-images";
import { ReactionBar } from "./reaction-bar";
import { RelativeTime } from "./relative-time";
import { useSession } from "./session-provider";

export function PostCard({ post }: { post: Post }) {
  const session = useSession();
  const deletePost = useDeletePost();
  const isMine = session.user?.id === post.author.id;
  const [commentsOpen, setCommentsOpen] = useState(false);

  return (
    <article className="border-b border-neutral-200 bg-white px-4 py-3">
      <header className="flex items-center gap-2 text-sm">
        <span className="font-bold">{post.author.name}</span>
        <span className="text-neutral-500">
          · <RelativeTime ms={post.createdAt} />
        </span>
        {isMine && (
          <button
            type="button"
            // 見た目は小さいまま、押せる範囲(縦 32px)を広げる
            className="-my-1 -mr-2 ml-auto inline-flex min-h-8 items-center px-2 text-xs text-neutral-500 hover:text-red-700"
            onClick={() => {
              if (confirm("この投稿を削除しますか？")) deletePost.mutate(post.id);
            }}
          >
            削除
          </button>
        )}
      </header>
      {/* whitespace-pre-wrap: 改行をそのまま表示 / break-words: 長い URL などを折り返す。
          React は文字列を自動でエスケープするので、本文に HTML が入っていても実行されない */}
      {post.body && <p className="mt-1 whitespace-pre-wrap break-words">{post.body}</p>}
      <PostImages images={post.images} />

      <footer className="mt-2 flex items-start justify-between gap-2">
        <ReactionBar post={post} canReact={session.status === "ready"} />
        <button
          type="button"
          onClick={() => setCommentsOpen((v) => !v)}
          aria-expanded={commentsOpen}
          aria-label={`コメント ${post.commentCount}件`}
          className="shrink-0 rounded-full px-2 py-0.5 text-sm text-neutral-500 hover:bg-neutral-100"
        >
          💬 {post.commentCount}
        </button>
      </footer>
      {commentsOpen && <CommentSection postId={post.id} />}
    </article>
  );
}
