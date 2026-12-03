"use client";
/**
 * 投稿一覧ページ(フェーズ1では API との疎通確認だけ)。
 *
 * static export なので、このページは「ビルド時に作られた HTML + ブラウザで動く JS」になる。
 * データは表示後にブラウザから /api を呼んで取ってくる。
 */
import type { HealthResponse } from "@app/shared";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export default function HomePage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.api.health
      .$get()
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setHealth(await res.json());
      })
      .catch((e: unknown) => setError(String(e)));
  }, []);

  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-2xl font-bold">simpleNote</h1>
      <p className="mt-2 text-sm text-neutral-500">フェーズ1: API と DB の疎通確認</p>

      <section className="mt-6 rounded-lg border border-neutral-200 bg-white p-4">
        {error && <p className="text-red-600">API エラー: {error}</p>}
        {!error && !health && <p>読み込み中…</p>}
        {health && (
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt>API</dt>
            <dd>OK</dd>
            <dt>users の件数</dt>
            <dd>{health.db.users}</dd>
            <dt>posts の件数</dt>
            <dd>{health.db.posts}</dd>
          </dl>
        )}
      </section>
    </main>
  );
}
