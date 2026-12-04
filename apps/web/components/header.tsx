"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { isTurnstileWaiting, subscribeTurnstileWaiting } from "@/lib/turnstile";
import { useSession } from "./session-provider";
import { UserGlyph } from "./user-glyph";

export function Header() {
  const session = useSession();
  // ロボット確認のチェックボックスが画面の下に出ているか
  const turnstileWaiting = useSyncExternalStore(
    subscribeTurnstileWaiting,
    isTurnstileWaiting,
    () => false,
  );

  return (
    // 黒い帯。ページでいちばん強い黒をここに置き、下の白い列との対比で全体を締める
    <header className="sticky top-0 z-10 bg-black text-white">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
        <Link href="/" className="text-xl font-black tracking-tight focus-visible:outline-white">
          simpleNote
        </Link>
        <span className="flex items-center gap-2 text-sm text-neutral-300">
          {session.user && <UserGlyph id={session.user.id} size={24} />}
          {session.user && (
            // エラー表示と並ぶと狭い画面では収まらないので、そのときは名前を sm 以上でだけ出す
            <span
              className={
                session.status === "ready"
                  ? undefined
                  : session.status === "error"
                    ? "hidden text-neutral-400 sm:inline"
                    : "text-neutral-400"
              }
            >
              {session.user.name}
            </span>
          )}
          {session.status === "error" ? (
            // 名前がキャッシュから出せても、確認に失敗している間はリアクションもコメントもできない。
            // そのことと、やり直す手段をここで見せる
            <span role="alert" className="flex items-center gap-2 whitespace-nowrap">
              {/* 黒地なので明るい赤(黒地で 7:1)。白地で使う red-700 では読みにくい */}
              <span className="text-red-400">接続エラー</span>
              <button
                type="button"
                onClick={session.retry}
                className="rounded-full border border-white px-3 py-1 font-bold text-white hover:bg-white/10 focus-visible:outline-white"
              >
                再接続
              </button>
            </span>
          ) : (
            // キャッシュの名前が出せるとき(2回目以降)は、すぐ終わるので出さない。確認待ちのときは出す
            session.status === "loading" &&
            (!session.user || turnstileWaiting) && (
              // 接続(匿名ユーザーの作成・確認)が終わるまで、リアクションとコメントはできない。
              // その理由を文字で出す。role="status" でスクリーンリーダーにも伝える
              <span role="status" className="whitespace-nowrap text-neutral-400">
                {turnstileWaiting ? "下の確認を押してください" : "接続中…"}
              </span>
            )
          )}
        </span>
      </div>
    </header>
  );
}
