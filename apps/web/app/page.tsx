"use client";
/**
 * 投稿一覧ページ(フェーズ2: セッションの確認まで。投稿の表示はフェーズ3)。
 */
import { useSession } from "@/components/session-provider";

export default function HomePage() {
  const session = useSession();

  return (
    <main className="mx-auto max-w-xl p-4">
      <section className="rounded-lg border border-neutral-200 bg-white p-4 text-sm">
        {session.status === "ready" && (
          <p>
            ようこそ、<span className="font-bold">{session.user.name}</span> さん。
            <br />
            <span className="text-neutral-500">
              (登録日時: {new Date(session.user.createdAt).toLocaleString("ja-JP")})
            </span>
          </p>
        )}
        {session.status === "loading" && <p>準備中…</p>}
        {session.status === "error" && <p className="text-red-600">{session.error}</p>}
      </section>
      <p className="mt-4 text-center text-sm text-neutral-400">投稿の一覧はフェーズ3で作ります</p>
    </main>
  );
}
