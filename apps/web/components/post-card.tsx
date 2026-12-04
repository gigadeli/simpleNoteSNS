"use client";
import type { Post } from "@app/shared";
import Link from "next/link";
import { useState } from "react";
import { useDeletePost } from "@/lib/posts";
import { userHref } from "@/lib/users";
import { CommentSection } from "./comment-section";
import { LinkifiedText } from "./linkified-text";
import { PostImages } from "./post-images";
import { ReactionBar } from "./reaction-bar";
import { RelativeTime } from "./relative-time";
import { useSession } from "./session-provider";
import { UserGlyph } from "./user-glyph";
import { UserLink } from "./user-link";

export function PostCard({ post }: { post: Post }) {
  const session = useSession();
  const deletePost = useDeletePost();
  const isMine = session.user?.id === post.author.id;
  const [commentsOpen, setCommentsOpen] = useState(false);

  return (
    // 左に印、右に中身。印の列で、誰の投稿かを縦に目で追える
    <article className="flex gap-3 border-b border-neutral-200 px-4 py-4">
      <Link href={userHref(post.author.id)} tabIndex={-1} aria-hidden="true" className="h-fit">
        <UserGlyph id={post.author.id} />
      </Link>
      <div className="min-w-0 flex-1">
        {/* 名前と時刻は中黒でつながず、太さと濃さの差で分ける */}
        <header className="flex items-baseline gap-2 text-sm">
          <UserLink user={post.author} />
          <span className="text-[13px] text-neutral-500 tabular-nums">
            <RelativeTime ms={post.createdAt} />
          </span>
          {isMine && (
            <button
              type="button"
              // 見た目は小さいまま、押せる範囲(縦 32px)を広げる
              className="-my-1 -mr-2 ml-auto inline-flex min-h-8 items-center self-center px-2 text-xs text-neutral-500 hover:text-red-700"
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
          <p className="mt-1 whitespace-pre-wrap break-words text-base leading-7 font-medium text-black">
            <LinkifiedText text={post.body} />
          </p>
        )}
        <PostImages images={post.images} />

        <footer className="mt-3 flex items-start justify-between gap-2">
          <ReactionBar post={post} canReact={session.status === "ready"} />
          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            aria-expanded={commentsOpen}
            aria-label={`コメント ${post.commentCount}件`}
            className="-mr-2 shrink-0 rounded-full px-3 py-1 text-[13px] text-neutral-500 hover:bg-neutral-100 hover:text-black"
          >
            コメント <span className="tabular-nums">{post.commentCount}</span>
          </button>
        </footer>
        {commentsOpen && <CommentSection postId={post.id} />}
      </div>
    </article>
  );
}
