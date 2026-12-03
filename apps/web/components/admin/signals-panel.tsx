"use client";
/** BAN の目印の一覧(フェーズ7)。巻き込みが起きている目印は、ここから個別に外せる */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { Badge, ErrorMessage, formatDate } from "./ui";
import { SIGNAL_LABEL } from "./user-detail";

export function SignalsPanel() {
  const queryClient = useQueryClient();
  const signals = useQuery({
    queryKey: ["admin", "signals"],
    queryFn: () => parseResponse(adminApi.signals.$get()),
  });
  const remove = useMutation({
    mutationFn: (id: string) => adminApi.signals[":id"].$delete({ param: { id } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin"] }),
  });

  if (signals.error) return <ErrorMessage error={signals.error} />;
  const rows = signals.data?.items ?? [];
  const now = Date.now();

  return (
    <div className="overflow-x-auto rounded-lg bg-white shadow-sm">
      <table className="w-full text-sm">
        <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
          <tr>
            <th className="p-2">種類</th>
            <th className="p-2">値（先頭）</th>
            <th className="p-2">元のユーザー</th>
            <th className="p-2">作成</th>
            <th className="p-2">期限</th>
            <th className="p-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="border-t border-neutral-100">
              <td className="p-2">
                <Badge tone={s.kind === "device" || s.kind === "ip" ? "red" : "gray"}>
                  {SIGNAL_LABEL[s.kind]}
                </Badge>
              </td>
              <td className="p-2 font-mono text-xs">{s.value}</td>
              <td className="p-2 font-bold">{s.source.name}</td>
              <td className="p-2 text-xs">{formatDate(s.createdAt)}</td>
              <td className="p-2 text-xs">
                {s.expiresAt === null ? "無期限" : formatDate(s.expiresAt)}
                {s.expiresAt !== null && s.expiresAt < now && (
                  <span className="ml-1 text-neutral-400">（期限切れ）</span>
                )}
              </td>
              <td className="p-2 text-right">
                <button
                  type="button"
                  disabled={remove.isPending}
                  onClick={() => {
                    if (confirm("この目印を消しますか？")) remove.mutate(s.id);
                  }}
                  className="text-red-600 hover:underline"
                >
                  消す
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {signals.status === "success" && rows.length === 0 && (
        <p className="p-4 text-center text-sm text-neutral-500">目印はありません</p>
      )}
    </div>
  );
}
