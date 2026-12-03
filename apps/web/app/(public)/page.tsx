"use client";
/**
 * 投稿一覧ページ。
 * 上に「投稿する」への入口、その下にタイムライン、右下に投稿ボタン(＋)。
 */
import Link from "next/link";
import { Timeline } from "@/components/timeline";

export default function HomePage() {
  return (
    // 広い画面では、左右の細い線で本文の列の範囲を示す(カードや影の代わり)
    <main className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-xl pb-24 md:border-x md:border-neutral-200">
      <h1 className="sr-only">タイムライン</h1>
      <Link
        href="/post"
        className="block border-b border-neutral-200 px-4 py-4 text-neutral-600 hover:bg-neutral-50"
      >
        いまなにしてる？
      </Link>

      <Timeline />

      <Link
        href="/post"
        aria-label="投稿する"
        // 影は使わず、白い縁取り(ring)で下の投稿と分ける
        className="fixed right-6 bottom-6 flex h-14 w-14 items-center justify-center rounded bg-sky-700 text-3xl text-white ring-4 ring-white hover:bg-sky-800"
      >
        ＋
      </Link>
    </main>
  );
}
