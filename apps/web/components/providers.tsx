"use client";
/**
 * アプリ全体(一般用のページと管理画面の両方)を包む Provider。
 * layout.tsx はサーバーコンポーネントなので、"use client" が必要な Provider はここに集める。
 *
 * SessionProvider(匿名ユーザーの自動作成)は一般用のページだけで使うので、
 * ここではなく app/(public)/layout.tsx に置いている。
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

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

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
