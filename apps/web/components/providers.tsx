"use client";
/**
 * アプリ全体を包む Provider をまとめる。
 * layout.tsx はサーバーコンポーネントなので、"use client" が必要な Provider はここに集める。
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { SessionProvider } from "./session-provider";

export function Providers({ children }: { children: ReactNode }) {
  // useState で作る: 再レンダリングのたびに QueryClient(=キャッシュ)が作り直されないように
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000, // 30秒間は「新しい」とみなし、再取得しない
            // タブに戻るたびに全ページを取り直すと、無料枠のリクエスト数を消費するので切る
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>{children}</SessionProvider>
    </QueryClientProvider>
  );
}
