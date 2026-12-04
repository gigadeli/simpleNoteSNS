/**
 * 一般用ページ(/)の共通レイアウト。投稿は / の上に開くダイアログで行う。
 *
 * フォルダ名の (public) は「ルートグループ」: 丸かっこで囲んだフォルダ名は URL に含まれない。
 *   app/(public)/page.tsx       → /
 * URL を変えずに、一般用ページと管理画面(app/admin)とでレイアウトを分けるために使っている。
 */
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { SessionProvider } from "@/components/session-provider";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      {/* 列の外は薄い灰色(canvas)、列そのものは白。広い画面で本文の列が浮いて見える */}
      <div className="min-h-dvh bg-canvas text-black">
        <Header />
        {children}
      </div>
    </SessionProvider>
  );
}
