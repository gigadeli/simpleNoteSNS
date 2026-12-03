"use client";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { Badge, ErrorMessage, formatDate, LoadMore } from "./ui";
import { describeFlag, UserDetail } from "./user-detail";

type Search = { by: "name" | "ip"; text: string; flagged: boolean };

export function UsersPanel({
  onShowPosts,
}: {
  onShowPosts: (userId: string, name: string) => void;
}) {
  const [search, setSearch] = useState<Search>({ by: "name", text: "", flagged: false });
  const [openId, setOpenId] = useState<string | null>(null);

  const users = useInfiniteQuery({
    queryKey: ["admin", "users", search],
    queryFn: ({ pageParam }) =>
      parseResponse(
        adminApi.users.$get({
          query: {
            ...(search.text ? { [search.by === "ip" ? "ip" : "q"]: search.text } : {}),
            ...(search.flagged ? { flagged: "1" as const } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const rows = users.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <form
        key={`${search.by}:${search.text}`}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setSearch({
            by: f.get("by") === "ip" ? "ip" : "name",
            text: String(f.get("q") ?? "").trim(),
            flagged: f.get("flagged") === "on",
          });
        }}
        className="mb-3 flex flex-wrap items-center gap-2"
      >
        <select
          name="by"
          defaultValue={search.by}
          className="rounded border border-neutral-300 bg-white px-2 py-1.5 text-sm"
        >
          <option value="name">名前</option>
          <option value="ip">IP アドレス</option>
        </select>
        <input
          name="q"
          defaultValue={search.text}
          placeholder="名前の一部、または IP アドレス（完全一致）"
          className="min-w-48 flex-1 rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm"
        />
        <label className="flex items-center gap-1 text-sm">
          <input type="checkbox" name="flagged" defaultChecked={search.flagged} />
          印のあるユーザーだけ
        </label>
        <button type="submit" className="rounded bg-neutral-800 px-4 py-1.5 text-sm text-white">
          検索
        </button>
      </form>

      {users.error ? (
        <ErrorMessage error={users.error} />
      ) : (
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
              {rows.map((u) => {
                const flag = u.flagReason ? describeFlag(u.flagReason) : null;
                return (
                  <Fragment key={u.id}>
                    <tr className="border-t border-neutral-100">
                      <td className="p-2 font-bold">{u.name}</td>
                      <td className="space-x-1 p-2">
                        {u.status === "banned" ? (
                          <Badge tone="red">BAN</Badge>
                        ) : (
                          <Badge tone="green">有効</Badge>
                        )}
                        {flag && <Badge tone={flag.tone}>{flag.text}</Badge>}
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
                          aria-expanded={openId === u.id}
                          onClick={() => setOpenId(openId === u.id ? null : u.id)}
                          className="text-sky-700 hover:underline"
                        >
                          {openId === u.id ? "閉じる" : "詳細・BAN"}
                        </button>
                      </td>
                    </tr>
                    {openId === u.id && (
                      <tr>
                        <td colSpan={6}>
                          <UserDetail
                            user={u}
                            onSelectUser={(name) => {
                              setOpenId(null);
                              setSearch({ by: "name", text: name, flagged: false });
                            }}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          {users.status === "success" && rows.length === 0 && (
            <p className="p-4 text-center text-sm text-neutral-500">該当するユーザーはいません</p>
          )}
        </div>
      )}
      <LoadMore
        hasNextPage={users.hasNextPage}
        isFetching={users.isFetchingNextPage}
        onClick={() => users.fetchNextPage()}
      />
    </div>
  );
}
