import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "@/components/header";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "simpleNote",
  description: "200文字の短文投稿サイト",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body className="min-h-dvh bg-neutral-50 text-neutral-900">
        <Providers>
          <Header />
          {children}
        </Providers>
      </body>
    </html>
  );
}
