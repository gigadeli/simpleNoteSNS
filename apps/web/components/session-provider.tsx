"use client";
/**
 * セッション情報を React の Context で配る。
 * どのコンポーネントからでも useSession() で「自分」を取り出せる。
 *
 * 確認に失敗したとき(通信エラーなど)は status: "error" になる。
 * retry() でもう一度 ensureSession() をやり直せる(ヘッダーの「再接続」ボタンから呼ぶ)。
 */
import type { PublicUser } from "@app/shared";
import { createContext, type ReactNode, use, useCallback, useEffect, useState } from "react";
import { ensureSession, readCachedUser } from "@/lib/session";

type SessionState =
  | { status: "loading"; user: PublicUser | null } // user はキャッシュ(仮表示用)
  | { status: "ready"; user: PublicUser }
  | { status: "error"; user: PublicUser | null; error: string };

type SessionContextValue = SessionState & { retry: () => void };

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading", user: null });
  // 数字を変えると下の useEffect がもう一度走る(= 再試行)
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt は再試行のきっかけとしてだけ使う
  useEffect(() => {
    // localStorage はブラウザにしかないので、useEffect の中で読む。
    // (static export の HTML はビルド時に作られるため、そこでは読めない)
    setState((s) => ({ status: "loading", user: s.user ?? readCachedUser() }));

    let cancelled = false;
    ensureSession()
      .then((user) => {
        if (!cancelled) setState({ status: "ready", user });
      })
      .catch((e: unknown) => {
        if (!cancelled) setState((s) => ({ status: "error", user: s.user, error: String(e) }));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return <SessionContext value={{ ...state, retry }}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  // React 19 の use() は useContext と同じ働き(条件分岐の中でも呼べる)
  const ctx = use(SessionContext);
  if (!ctx) throw new Error("useSession は SessionProvider の内側で使ってください");
  return ctx;
}
