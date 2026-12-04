"use client";
import type { Post } from "@app/shared";
import { useState } from "react";
import { useDeletePost } from "@/lib/posts";
import { CommentSection } from "./comment-section";
import { LinkifiedText } from "./linkified-text";
import { PostImages } from "./post-images";
import { ReactionBar } from "./reaction-bar";
import { RelativeTime } from "./relative-time";
import { useSession } from "./session-provider";
import { UserLink } from "./user-link";

export function PostCard({ post }: { post: Post }) {
  const session = useSession();
  const deletePost = useDeletePost();
  const isMine = session.user?.id === post.author.id;
  const [commentsOpen, setCommentsOpen] = useState(false);

  return (
    <article className="border-b border-rule px-4 py-4">
      {/* 名前は左、時刻は右端(中黒でつながない)。自分の投稿なら時刻の右に「削除」 */}
      <header className="flex items-center gap-3 text-[13px]">
        <UserLink user={post.author} />
        <span className="ml-auto text-ink-muted tabular-nums">
          <RelativeTime ms={post.createdAt} />
        </span>
        {isMine && (
          <button
            type="button"
            // 見た目は小さいまま、押せる範囲(縦 32px)を広げる
            className="-my-1 -mr-2 inline-flex min-h-8 items-center px-2 text-xs text-ink-muted hover:text-shu"
            onClick={() => {
              if (confirm("この投稿を削除しますか？")) deletePost.mutate(post.id);
            }}
          >
            削除
          </button>
        )}
      </header>
      {/* whitespace-pre-wrap: 改行をそのまま表示 / break-words: 長い URL などを折り返す。
          React は文字列を自動でエスケープするので、本文に HTML が入っていても実行されない。
          本文の中の http(s) の URL はリンクにする */}
      {post.body && (
        // 本文だけ明朝。紙に書いた字として読ませる(明朝はゴシックより行間を広めに)
        <p className="mt-1.5 whitespace-pre-wrap break-words font-mincho text-base leading-[1.8] text-ink">
          <LinkifiedText text={post.body} />
        </p>
      )}
      <PostImages images={post.images} />

      <footer className="mt-2 flex items-start justify-between gap-2">
        <ReactionBar post={post} canReact={session.status === "ready"} />
        <button
          type="button"
          onClick={() => setCommentsOpen((v) => !v)}
          aria-expanded={commentsOpen}
          aria-label={`コメント ${post.commentCount}件`}
          className="shrink-0 rounded px-2 py-0.5 text-[13px] text-ink-muted hover:bg-rule/25"
        >
          コメント <span className="tabular-nums">{post.commentCount}</span>
        </button>
      </footer>
      {commentsOpen && <CommentSection postId={post.id} />}
    </article>
  );
}
