"use client";
import Link from "next/link";
import { useSession } from "./session-provider";

export function Header() {
  const session = useSession();

  return (
    <header className="sticky top-0 z-10 border-b border-rule bg-white/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between gap-3 px-4">
        <Link href="/" className="text-lg font-bold">
          simpleNote
        </Link>
        <span className="flex items-center gap-2 text-sm text-ink-muted">
          {session.user && (
            // エラー表示と並ぶと狭い画面では収まらないので、そのときは名前を sm 以上でだけ出す
            <span
              className={
                session.status === "ready"
                  ? undefined
                  : session.status === "error"
                    ? "hidden text-ink-muted sm:inline"
                    : "text-ink-muted"
              }
            >
              {session.user.name}
            </span>
          )}
          {session.status === "error" ? (
            // 名前がキャッシュから出せても、確認に失敗している間はリアクションもコメントもできない。
            // そのことと、やり直す手段をここで見せる
            <span role="alert" className="flex items-center gap-2 whitespace-nowrap">
              <span className="text-shu">接続エラー</span>
              <button
                type="button"
                onClick={session.retry}
                className="rounded border border-ink px-3 py-1 font-bold text-ink hover:bg-rule/25"
              >
                再接続
              </button>
            </span>
          ) : (
            !session.user && (
              <span
                aria-hidden="true"
                className="inline-block h-4 w-24 animate-pulse rounded bg-rule/50"
              />
            )
          )}
        </span>
      </div>
    </header>
  );
}
