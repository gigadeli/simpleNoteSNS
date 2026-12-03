/**
 * 一般用ページ(/ と /post)の共通レイアウト。
 *
 * フォルダ名の (public) は「ルートグループ」: 丸かっこで囲んだフォルダ名は URL に含まれない。
 *   app/(public)/page.tsx       → /
 *   app/(public)/post/page.tsx  → /post
 * URL を変えずに、一般用ページと管理画面(app/admin)とでレイアウトを分けるために使っている。
 */
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { SessionProvider } from "@/components/session-provider";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <Header />
      {children}
      {/* 記録している情報の告知(フェーズ7)。何を集めているかは利用者に伝える */}
      <footer className="mx-auto max-w-xl px-4 pt-4 pb-24 text-center text-xs text-gray-400">
        荒らし対策のため、書き込みのときに IP アドレス(ハッシュ化して保存)と、
        端末・ブラウザの情報を記録しています。記録は最長90日で削除します。
      </footer>
    </SessionProvider>
  );
}
