"use client";
/**
 * 投稿一覧ページ。
 * 上に絞り込み欄、その下にタイムライン、右下に投稿ボタン(＋)。＋で投稿ダイアログが開く。
 *
 * 絞り込みの条件は URL のクエリ(/?mine=1&q=...)に持つ。
 * useSearchParams は静的書き出しの HTML を作るときには値がないので、Suspense で囲む必要がある
 * (囲まないとビルドが失敗する)。中身はブラウザで URL を読んでから表示される。
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { PostDialog } from "@/components/post-dialog";
import { Timeline } from "@/components/timeline";
import { TimelineFilterBar } from "@/components/timeline-filter-bar";
import { parseTimelineFilter, type TimelineFilter, toTimelineQuery } from "@/lib/timeline-filter";

export default function HomePage() {
  const [composing, setComposing] = useState(false);

  return (
    // 白い列。外側の灰色(canvas)との差で範囲が分かるので、枠線は付けない
    <main className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-xl bg-white pb-24">
      <h1 className="sr-only">タイムライン</h1>

      <Suspense fallback={<p className="p-6 text-center text-neutral-500">読み込み中…</p>}>
        <FilteredTimeline />
      </Suspense>

      <button
        type="button"
        onClick={() => setComposing(true)}
        aria-label="投稿する"
        aria-haspopup="dialog"
        // ページより上に浮くものなので、影を付ける(影を使うのはこれとダイアログだけ)
        className="fixed right-5 bottom-5 flex h-14 w-14 items-center justify-center rounded-full bg-black text-3xl leading-none text-white shadow-[0_10px_30px_-6px_rgba(0,0,0,0.45)] motion-safe:transition-transform motion-safe:hover:scale-105 motion-safe:active:scale-95"
      >
        ＋
      </button>

      <PostDialog
        open={composing}
        onClose={() => setComposing(false)}
        onPosted={() => {
          setComposing(false);
          // 新しい投稿は一覧の先頭に入るので、そこを見せる
          window.scrollTo({ top: 0 });
        }}
      />
    </main>
  );
}

function FilteredTimeline() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const filter = parseTimelineFilter(new URLSearchParams(searchParams.toString()));

  // 条件を変えるたびに履歴を1つ積む。戻るボタンで1つ前の条件に戻れる
  const setFilter = (next: TimelineFilter) => {
    const qs = new URLSearchParams(toTimelineQuery(next)).toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  return (
    <>
      <TimelineFilterBar filter={filter} onChange={setFilter} />
      <Timeline filter={filter} onClearFilter={() => setFilter({})} />
    </>
  );
}
