"use client";
/**
 * 投稿一覧ページ。
 * 上に「投稿する」への入口、その下にタイムライン、右下に投稿ボタン(＋)。
 */
import Link from "next/link";
import { Timeline } from "@/components/timeline";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-xl pb-24">
      <Link
        href="/post"
        className="block border-b border-neutral-200 bg-white px-4 py-4 text-neutral-400 hover:bg-neutral-50"
      >
        いまなにしてる？
      </Link>

      <Timeline />

      <Link
        href="/post"
        aria-label="投稿する"
        className="fixed right-6 bottom-6 flex h-14 w-14 items-center justify-center rounded-full bg-sky-500 text-3xl text-white shadow-lg hover:bg-sky-600"
      >
        ＋
      </Link>
    </main>
  );
}
