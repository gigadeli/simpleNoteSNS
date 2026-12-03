"use client";
/**
 * タイムライン(無限スクロール)。
 *
 * 一番下に見えない目印(sentinel)の div を置き、IntersectionObserver で
 * 「目印が画面に入ったら次のページを読む」。スクロールイベントを毎回監視するより軽い。
 */
import { useEffect, useRef } from "react";
import { useTimeline } from "@/lib/posts";
import { hasTimelineFilter, type TimelineFilter } from "@/lib/timeline-filter";
import { PostCard } from "./post-card";
import { useSession } from "./session-provider";

export function Timeline({
  filter,
  onClearFilter,
}: {
  filter: TimelineFilter;
  onClearFilter: () => void;
}) {
  const session = useSession();
  const {
    data,
    status,
    refetch,
    isRefetching,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useTimeline(filter, {
    // 「自分の投稿だけ」は、誰なのか(セッション)が決まってから取る。
    // 先に取ると、まだ自分が分からず「0件」と出てしまう
    enabled: !filter.mine || session.status === "ready",
  });
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        // 続きの読み込みに失敗したら、自動では読み直さない(失敗を繰り返さないよう、ボタンで読み直す)
        if (entries[0]?.isIntersecting && !isFetchingNextPage && !isFetchNextPageError)
          fetchNextPage();
      },
      { rootMargin: "400px" }, // 画面の下端より 400px 手前で読み始める(待ち時間を見せないため)
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  // 「自分の投稿だけ」は誰なのか分からないと取れない。確認に失敗したら、待たせ続けずにそう伝える
  if (filter.mine && session.status === "error") {
    return (
      <div role="alert" className="p-6 text-center">
        <p className="text-red-700">接続できないため、自分の投稿を表示できません</p>
        <RetryButton onClick={session.retry} busy={false} />
      </div>
    );
  }
  if (status === "pending") return <p className="p-6 text-center text-neutral-600">読み込み中…</p>;
  // 続きのページの読み込みに失敗したときも status は "error" になる。
  // そのときは読み込み済みの投稿を残したいので、全体のエラーは「まだ何も表示していない」ときだけ出す
  if (!data) {
    // 失敗を「投稿がない」と見せない。原因の見当と、やり直す手段を出す
    return (
      <div role="alert" className="p-6 text-center">
        <p className="text-red-700">タイムラインを読み込めませんでした</p>
        <p className="mt-1 text-sm text-neutral-600">通信状況を確かめて、もう一度お試しください</p>
        <RetryButton onClick={() => refetch()} busy={isRefetching} />
      </div>
    );
  }

  const posts = data.pages.flatMap((p) => p.items);
  if (posts.length === 0) {
    // 絞り込み中の0件を「まだ投稿がない」と見せない。条件を外す手段を出す
    if (hasTimelineFilter(filter)) {
      return (
        <div className="p-6 text-center">
          <p className="text-neutral-600">条件に合う投稿はありません</p>
          <button
            type="button"
            onClick={onClearFilter}
            className="mt-3 rounded border border-neutral-950 bg-white px-4 py-1.5 text-sm font-bold text-neutral-800 hover:bg-neutral-100"
          >
            条件をクリア
          </button>
        </div>
      );
    }
    return <p className="p-6 text-center text-neutral-600">まだ投稿がありません</p>;
  }

  return (
    <div>
      {posts.map((post) => (
        <PostCard key={post.id} post={post} />
      ))}
      <div ref={sentinelRef} />
      {isFetchNextPageError ? (
        <div role="alert" className="p-4 text-center text-sm">
          <p className="text-red-700">続きを読み込めませんでした</p>
          <RetryButton onClick={() => fetchNextPage()} busy={isFetchingNextPage} />
        </div>
      ) : (
        <p className="p-4 text-center text-xs text-neutral-600">
          {isFetchingNextPage ? "読み込み中…" : hasNextPage ? "" : "これ以上の投稿はありません"}
        </p>
      )}
    </div>
  );
}

function RetryButton({ onClick, busy }: { onClick: () => void; busy: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="mt-3 rounded border border-neutral-950 bg-white px-4 py-1.5 text-sm font-bold text-neutral-800 hover:bg-neutral-100 disabled:opacity-40"
    >
      {busy ? "読み込み中…" : "もう一度読み込む"}
    </button>
  );
}
