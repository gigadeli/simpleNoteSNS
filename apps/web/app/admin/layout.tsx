import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  title: "simpleNote 管理画面",
  robots: { index: false }, // 検索エンジンに載せない
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-neutral-100">
      <header className="border-b border-neutral-300 bg-neutral-800 text-white">
        <div className="mx-auto flex h-12 max-w-5xl items-center px-4 font-bold">
          simpleNote 管理画面
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-4">{children}</main>
    </div>
  );
}
