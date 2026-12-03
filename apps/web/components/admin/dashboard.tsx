"use client";
import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { ErrorMessage } from "./ui";

export function Dashboard() {
  const { data, error } = useQuery({
    queryKey: ["admin", "stats"],
    queryFn: () => parseResponse(adminApi.stats.$get()),
  });
  if (error) return <ErrorMessage error={error} />;
  if (!data) return <p className="text-sm text-neutral-500">読み込み中…</p>;

  const cards = [
    { label: "ユーザー", value: data.users },
    { label: "BAN 中", value: data.bannedUsers },
    { label: "投稿", value: data.posts },
    { label: "過去24時間の投稿", value: data.postsLast24h },
    { label: "コメント", value: data.comments },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      {cards.map((card) => (
        <div key={card.label} className="rounded-lg bg-white p-4 shadow-sm">
          <div className="text-xs text-neutral-500">{card.label}</div>
          <div className="mt-1 text-2xl font-bold tabular-nums">{card.value}</div>
        </div>
      ))}
    </div>
  );
}
