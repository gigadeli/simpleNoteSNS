"use client";
/**
 * ユーザー詳細ページ(/user?id=...)。
 * 名前と登録日、投稿・コメント・リアクションの件数を出す。
 *
 * 静的書き出しでは、ユーザーごとのページ(/user/[id])を前もって作れない。
 * そのため1枚のページを作り、表示する人は URL のクエリから読む。
 * useSearchParams はビルド時には値がないので Suspense で囲む(囲まないとビルドが失敗する)。
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { errorCode } from "@/lib/fetcher";
import { useUserProfile } from "@/lib/users";

export default function UserPage() {
  return (
    <main className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-xl md:border-x md:border-rule">
      <div className="border-b border-rule px-4 py-3 text-sm">
        <Link href="/" className="text-ink-muted hover:text-ink hover:underline">
          ← タイムラインへ戻る
        </Link>
      </div>
      <Suspense fallback={<Loading />}>
        <UserProfile />
      </Suspense>
    </main>
  );
}

function Loading() {
  return <p className="p-6 text-center text-ink-muted">読み込み中…</p>;
}

function UserProfile() {
  const id = useSearchParams().get("id");
  const { data, error, status, refetch, isRefetching } = useUserProfile(id);

  if (!id || errorCode(error) === "not_found") {
    return (
      <div className="p-6 text-center">
        <h1 className="font-bold">ユーザーが見つかりません</h1>
        <p className="mt-1 text-sm text-ink-muted">URL が正しいか確かめてください</p>
      </div>
    );
  }
  if (status === "pending") return <Loading />;
  if (status === "error") {
    return (
      <div role="alert" className="p-6 text-center">
        <p className="text-shu">ユーザーの情報を読み込めませんでした</p>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isRefetching}
          className="mt-3 rounded border border-ink bg-white px-4 py-1.5 text-sm font-bold hover:bg-rule/25 disabled:opacity-40"
        >
          {isRefetching ? "読み込み中…" : "もう一度読み込む"}
        </button>
      </div>
    );
  }

  const { user, counts } = data;
  const joined = new Date(user.createdAt);
  return (
    <section className="px-4 py-5">
      <h1 className="text-xl font-bold">{user.name}</h1>
      <p className="mt-1 text-[13px] text-ink-muted">
        <time dateTime={joined.toISOString()} className="tabular-nums">
          {joined.toLocaleDateString("ja-JP")}
        </time>{" "}
        から利用
      </p>

      {/* 数字は等幅でそろえる。枠のカードは使わず、線で区切る */}
      <dl className="mt-5 grid grid-cols-2 border-t border-l border-rule sm:grid-cols-4">
        <Count label="投稿" value={counts.posts} />
        <Count label="コメント" value={counts.comments} />
        <Count label="付けたリアクション" value={counts.reactionsGiven} />
        <Count label="もらったリアクション" value={counts.reactionsReceived} />
      </dl>
      <p className="mt-2 text-xs text-ink-muted">削除された投稿とコメントは数えていません</p>
    </section>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse gap-1 border-r border-b border-rule px-3 py-3">
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-2xl font-bold tabular-nums">{value.toLocaleString("ja-JP")}</dd>
    </div>
  );
}
