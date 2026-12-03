"use client";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { Badge, ErrorMessage, formatDate, LoadMore, SearchBox } from "./ui";

export function UsersPanel({
  onShowPosts,
}: {
  onShowPosts: (userId: string, name: string) => void;
}) {
  const [q, setQ] = useState("");
  const queryClient = useQueryClient();

  const users = useInfiniteQuery({
    queryKey: ["admin", "users", q],
    queryFn: ({ pageParam }) =>
      parseResponse(
        adminApi.users.$get({
          query: { ...(q ? { q } : {}), ...(pageParam ? { cursor: pageParam } : {}) },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const setStatus = useMutation({
    mutationFn: (input: { id: string; status: "active" | "banned" }) =>
      parseResponse(
        adminApi.users[":id"].$patch({ param: { id: input.id }, json: { status: input.status } }),
      ),
    // 一覧・統計・ログが変わるので、管理画面のキャッシュをまとめて取り直す
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin"] }),
  });

  if (users.error) return <ErrorMessage error={users.error} />;
  const rows = users.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <SearchBox placeholder="名前で検索（部分一致）" onSearch={setQ} />
      <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
            <tr>
              <th className="p-2">名前</th>
              <th className="p-2">状態</th>
              <th className="p-2 text-right">投稿数</th>
              <th className="p-2">作成</th>
              <th className="p-2">最終アクセス</th>
              <th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="border-t border-neutral-100">
                <td className="p-2 font-bold">{u.name}</td>
                <td className="p-2">
                  {u.status === "banned" ? (
                    <Badge tone="red">BAN</Badge>
                  ) : (
                    <Badge tone="green">有効</Badge>
                  )}
                </td>
                <td className="p-2 text-right tabular-nums">{u.postCount}</td>
                <td className="p-2 text-xs">{formatDate(u.createdAt)}</td>
                <td className="p-2 text-xs">{formatDate(u.lastSeenAt)}</td>
                <td className="space-x-2 p-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => onShowPosts(u.id, u.name)}
                    className="text-sky-700 hover:underline"
                  >
                    投稿を見る
                  </button>
                  <button
                    type="button"
                    disabled={setStatus.isPending}
                    onClick={() => {
                      const next = u.status === "banned" ? "active" : "banned";
                      const label = next === "banned" ? "BAN" : "BAN 解除";
                      if (confirm(`${u.name} を${label}しますか？`)) {
                        setStatus.mutate({ id: u.id, status: next });
                      }
                    }}
                    className={
                      u.status === "banned"
                        ? "text-neutral-600 hover:underline"
                        : "text-red-600 hover:underline"
                    }
                  >
                    {u.status === "banned" ? "BAN 解除" : "BAN"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users.status === "success" && rows.length === 0 && (
          <p className="p-4 text-center text-sm text-neutral-500">該当するユーザーはいません</p>
        )}
      </div>
      <LoadMore
        hasNextPage={users.hasNextPage}
        isFetching={users.isFetchingNextPage}
        onClick={() => users.fetchNextPage()}
      />
    </div>
  );
}
