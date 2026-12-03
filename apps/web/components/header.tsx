"use client";
import Link from "next/link";
import { useSession } from "./session-provider";

export function Header() {
  const session = useSession();

  return (
    <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
        <Link href="/" className="text-lg font-bold">
          simpleNote
        </Link>
        <span className="flex items-center gap-2 text-sm text-neutral-600">
          {session.user && (
            // エラー表示と並ぶと狭い画面では収まらないので、そのときは名前を sm 以上でだけ出す
            <span
              className={
                session.status === "ready"
                  ? undefined
                  : session.status === "error"
                    ? "hidden text-neutral-500 sm:inline"
                    : "text-neutral-500"
              }
            >
              {session.user.name}
            </span>
          )}
          {session.status === "error" ? (
            // 名前がキャッシュから出せても、確認に失敗している間はリアクションもコメントもできない。
            // そのことと、やり直す手段をここで見せる
            <span role="alert" className="flex items-center gap-2 whitespace-nowrap">
              <span className="text-red-700">接続エラー</span>
              <button
                type="button"
                onClick={session.retry}
                className="rounded-full border border-neutral-300 px-3 py-1 font-bold text-neutral-800 hover:bg-neutral-100"
              >
                再接続
              </button>
            </span>
          ) : (
            !session.user && (
              <span
                aria-hidden="true"
                className="inline-block h-4 w-24 animate-pulse rounded bg-neutral-200"
              />
            )
          )}
        </span>
      </div>
    </header>
  );
}
