"use client";
import type { Post } from "@app/shared";
import { useDeletePost } from "@/lib/posts";
import { PostImages } from "./post-images";
import { RelativeTime } from "./relative-time";
import { useSession } from "./session-provider";

export function PostCard({ post }: { post: Post }) {
  const session = useSession();
  const deletePost = useDeletePost();
  const isMine = session.user?.id === post.author.id;

  return (
    <article className="border-b border-neutral-200 bg-white px-4 py-3">
      <header className="flex items-center gap-2 text-sm">
        <span className="font-bold">{post.author.name}</span>
        <span className="text-neutral-400">
          · <RelativeTime ms={post.createdAt} />
        </span>
        {isMine && (
          <button
            type="button"
            className="ml-auto text-xs text-neutral-400 hover:text-red-600"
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
    </article>
  );
}
