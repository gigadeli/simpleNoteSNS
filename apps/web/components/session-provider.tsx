"use client";
/**
 * セッション情報を React の Context で配る。
 * どのコンポーネントからでも useSession() で「自分」を取り出せる。
 */
import type { PublicUser } from "@app/shared";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { ensureSession, readCachedUser } from "@/lib/session";

type SessionState =
  | { status: "loading"; user: PublicUser | null } // user はキャッシュ(仮表示用)
  | { status: "ready"; user: PublicUser }
  | { status: "error"; user: PublicUser | null; error: string };

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading", user: null });

  useEffect(() => {
    // localStorage はブラウザにしかないので、useEffect の中で読む。
    // (static export の HTML はビルド時に作られるため、そこでは読めない)
    setState({ status: "loading", user: readCachedUser() });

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
  }, []);

  return <SessionContext value={state}>{children}</SessionContext>;
}

export function useSession(): SessionState {
  // React 19 の use() は useContext と同じ働き(条件分岐の中でも呼べる)
  const ctx = use(SessionContext);
  if (!ctx) throw new Error("useSession は SessionProvider の内側で使ってください");
  return ctx;
}
