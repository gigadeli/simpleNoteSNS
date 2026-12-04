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
import { UserGlyph } from "@/components/user-glyph";
import { errorCode } from "@/lib/fetcher";
import { useUserProfile } from "@/lib/users";

export default function UserPage() {
  return (
    <main className="mx-auto min-h-[calc(100dvh-3.5rem)] max-w-xl bg-white">
      <div className="border-b border-neutral-200 px-4 py-3 text-sm">
        <Link href="/" className="text-neutral-500 hover:text-black hover:underline">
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
  return <p className="p-6 text-center text-neutral-500">読み込み中…</p>;
}

function UserProfile() {
  const id = useSearchParams().get("id");
  const { data, error, status, refetch, isRefetching } = useUserProfile(id);

  if (!id || errorCode(error) === "not_found") {
    return (
      <div className="p-6 text-center">
        <h1 className="font-bold">ユーザーが見つかりません</h1>
        <p className="mt-1 text-sm text-neutral-500">URL が正しいか確かめてください</p>
      </div>
    );
  }
  if (status === "pending") return <Loading />;
  if (status === "error") {
    return (
      <div role="alert" className="p-6 text-center">
        <p className="text-red-700">ユーザーの情報を読み込めませんでした</p>
        <button
          type="button"
          onClick={() => refetch()}
          disabled={isRefetching}
          className="mt-3 rounded-full border border-black bg-white px-4 py-1.5 text-sm font-bold hover:bg-neutral-100 disabled:opacity-40"
        >
          {isRefetching ? "読み込み中…" : "もう一度読み込む"}
        </button>
      </div>
    );
  }

  const { user, counts } = data;
  const joined = new Date(user.createdAt);
  return (
    <section>
      {/* 黒い面に大きな印と名前。ヘッダーの黒とつながり、この人のページだと一目で分かる */}
      <div className="flex items-center gap-4 bg-black px-4 py-6 text-white">
        <UserGlyph id={user.id} size={72} />
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-black tracking-tight">{user.name}</h1>
          <p className="mt-1 text-[13px] text-neutral-400">
            <time dateTime={joined.toISOString()} className="tabular-nums">
              {joined.toLocaleDateString("ja-JP")}
            </time>{" "}
            から利用
          </p>
        </div>
      </div>

      {/* 件数は縦線で区切って横に並べる(狭い画面では2列×2行)。数字を大きく、名前を小さく */}
      <dl className="grid grid-cols-2 border-b border-neutral-200 sm:grid-cols-4">
        <Count label="投稿" value={counts.posts} />
        <Count label="コメント" value={counts.comments} />
        <Count label="付けたリアクション" value={counts.reactionsGiven} />
        <Count label="もらったリアクション" value={counts.reactionsReceived} />
      </dl>
      <p className="px-4 py-3 text-xs text-neutral-500">削除された投稿とコメントは数えていません</p>
    </section>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse gap-1 px-4 py-4 border-neutral-200 odd:border-r sm:not-last:border-r [&:nth-child(-n+2)]:border-b sm:[&:nth-child(-n+2)]:border-b-0">
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-3xl font-black tracking-tight tabular-nums">
        {value.toLocaleString("ja-JP")}
      </dd>
    </div>
  );
}
