"use client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { ErrorMessage, formatDate, LoadMore } from "./ui";

const ACTION_LABEL: Record<string, string> = {
  ban_user: "ユーザーを BAN",
  unban_user: "BAN を解除",
  delete_post: "投稿を削除",
  delete_comment: "コメントを削除",
  auto_ban: "自動 BAN（目印に一致）",
  delete_signal: "BAN の目印を削除",
};

export function LogsPanel() {
  const logs = useInfiniteQuery({
    queryKey: ["admin", "logs"],
    queryFn: ({ pageParam }) =>
      parseResponse(adminApi.logs.$get({ query: pageParam ? { cursor: pageParam } : {} })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  if (logs.error) return <ErrorMessage error={logs.error} />;
  const rows = logs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
            <tr>
              <th className="p-2">日時</th>
              <th className="p-2">管理者</th>
              <th className="p-2">操作</th>
              <th className="p-2">対象 ID</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((l) => (
              <tr key={l.id} className="border-t border-neutral-100">
                <td className="p-2 text-xs">{formatDate(l.createdAt)}</td>
                <td className="p-2">{l.adminEmail === "system" ? "（自動）" : l.adminEmail}</td>
                <td className="p-2">{ACTION_LABEL[l.action] ?? l.action}</td>
                <td className="p-2 font-mono text-xs">{l.targetId}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {logs.status === "success" && rows.length === 0 && (
          <p className="p-4 text-center text-sm text-neutral-500">まだ操作の記録はありません</p>
        )}
      </div>
      <LoadMore
        hasNextPage={logs.hasNextPage}
        isFetching={logs.isFetchingNextPage}
        onClick={() => logs.fetchNextPage()}
      />
    </div>
  );
}
