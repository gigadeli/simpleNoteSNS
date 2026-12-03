"use client";
/**
 * タイムライン(無限スクロール)。
 *
 * 一番下に見えない目印(sentinel)の div を置き、IntersectionObserver で
 * 「目印が画面に入ったら次のページを読む」。スクロールイベントを毎回監視するより軽い。
 */
import { useEffect, useRef } from "react";
import { useTimeline } from "@/lib/posts";
import { PostCard } from "./post-card";

export function Timeline() {
  const { data, error, status, fetchNextPage, hasNextPage, isFetchingNextPage } = useTimeline();
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isFetchingNextPage) fetchNextPage();
      },
      { rootMargin: "400px" }, // 画面の下端より 400px 手前で読み始める(待ち時間を見せないため)
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  if (status === "pending") return <p className="p-6 text-center text-neutral-400">読み込み中…</p>;
  if (status === "error") return <p className="p-6 text-center text-red-600">{error.message}</p>;

  const posts = data.pages.flatMap((p) => p.items);
  if (posts.length === 0) {
    return <p className="p-6 text-center text-neutral-400">まだ投稿がありません</p>;
  }

  return (
    <div>
      {posts.map((post) => (
        <PostCard key={post.id} post={post} />
      ))}
      <div ref={sentinelRef} />
      <p className="p-4 text-center text-xs text-neutral-400">
        {isFetchingNextPage ? "読み込み中…" : hasNextPage ? "" : "これ以上の投稿はありません"}
      </p>
    </div>
  );
}
