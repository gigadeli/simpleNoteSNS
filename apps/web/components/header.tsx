"use client";
import { useSession } from "./session-provider";

export function Header() {
  const session = useSession();

  return (
    <header className="sticky top-0 z-10 border-b border-neutral-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
        <span className="text-lg font-bold">simpleNote</span>
        <span className="text-sm text-neutral-600">
          {session.user ? (
            <span className={session.status === "loading" ? "opacity-60" : undefined}>
              {session.user.name}
            </span>
          ) : session.status === "error" ? (
            <span className="text-red-600">接続エラー</span>
          ) : (
            <span className="inline-block h-4 w-24 animate-pulse rounded bg-neutral-200" />
          )}
        </span>
      </div>
    </header>
  );
}
