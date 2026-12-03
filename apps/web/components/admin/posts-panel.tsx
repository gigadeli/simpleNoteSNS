"use client";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { Badge, ErrorMessage, formatDate, LoadMore, SearchBox } from "./ui";

export function PostsPanel({
  userFilter,
  onClearUserFilter,
}: {
  userFilter: { id: string; name: string } | null;
  onClearUserFilter: () => void;
}) {
  const [q, setQ] = useState("");
  const queryClient = useQueryClient();
  const userId = userFilter?.id;

  const posts = useInfiniteQuery({
    queryKey: ["admin", "posts", q, userId],
    queryFn: ({ pageParam }) =>
      parseResponse(
        adminApi.posts.$get({
          query: {
            ...(q ? { q } : {}),
            ...(userId ? { userId } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const deletePost = useMutation({
    mutationFn: (id: string) => parseResponse(adminApi.posts[":id"].$delete({ param: { id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin"] }),
  });

  if (posts.error) return <ErrorMessage error={posts.error} />;
  const rows = posts.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <SearchBox placeholder="本文で検索（部分一致）" onSearch={setQ} />
      {userFilter && (
        <p className="mb-3 flex items-center gap-2 text-sm">
          <span>
            <b>{userFilter.name}</b> の投稿
          </span>
          <button
            type="button"
            onClick={onClearUserFilter}
            className="text-sky-700 hover:underline"
          >
            絞り込みを解除
          </button>
        </p>
      )}

      <ul className="space-y-2">
        {rows.map((p) => (
          <li
            key={p.id}
            className={`rounded-lg bg-white p-3 shadow-sm ${p.deletedAt ? "opacity-60" : ""}`}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
              <span className="font-bold text-neutral-800">{p.author.name}</span>
              {p.author.status === "banned" && <Badge tone="red">BAN 中のユーザー</Badge>}
              <span>{formatDate(p.createdAt)}</span>
              {p.deletedAt && <Badge tone="gray">削除済み {formatDate(p.deletedAt)}</Badge>}
              {!p.deletedAt && (
                <button
                  type="button"
                  disabled={deletePost.isPending}
                  onClick={() => {
                    if (confirm("この投稿を削除しますか？（画像も削除されます）")) {
                      deletePost.mutate(p.id);
                    }
                  }}
                  className="ml-auto text-red-600 hover:underline"
                >
                  削除
                </button>
              )}
            </div>
            {p.body && <p className="mt-1 text-sm whitespace-pre-wrap break-words">{p.body}</p>}
            {p.images.length > 0 && (
              <div className="mt-2 flex gap-2">
                {p.images.map((img) => (
                  <a key={img.url} href={img.url} target="_blank" rel="noreferrer">
                    {/* biome-ignore lint/performance/noImgElement: static export のため */}
                    <img
                      src={img.url}
                      alt=""
                      loading="lazy"
                      className="h-20 w-20 rounded object-cover"
                    />
                  </a>
                ))}
              </div>
            )}
            <PostComments postId={p.id} commentCount={p.commentCount} />
          </li>
        ))}
      </ul>
      {posts.status === "success" && rows.length === 0 && (
        <p className="p-4 text-center text-sm text-neutral-500">該当する投稿はありません</p>
      )}
      <LoadMore
        hasNextPage={posts.hasNextPage}
        isFetching={posts.isFetchingNextPage}
        onClick={() => posts.fetchNextPage()}
      />
    </div>
  );
}

function PostComments({ postId, commentCount }: { postId: string; commentCount: number }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const comments = useQuery({
    queryKey: ["admin", "comments", postId],
    queryFn: () => parseResponse(adminApi.posts[":id"].comments.$get({ param: { id: postId } })),
    enabled: open,
  });
  const deleteComment = useMutation({
    mutationFn: (id: string) => parseResponse(adminApi.comments[":id"].$delete({ param: { id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin"] }),
  });

  return (
    <div className="mt-2 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="text-sky-700 hover:underline"
      >
        コメント {commentCount} 件 {open ? "▲" : "▼"}
      </button>
      {open && (
        <ul className="mt-1 space-y-1 border-l-2 border-neutral-200 pl-3">
          {comments.data?.items.map((cm) => (
            <li key={cm.id} className={cm.deletedAt ? "opacity-50" : ""}>
              <span className="font-bold">{cm.author.name}</span>{" "}
              <span className="text-neutral-400">{formatDate(cm.createdAt)}</span>{" "}
              {cm.deletedAt ? (
                <Badge tone="gray">削除済み</Badge>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (confirm("このコメントを削除しますか？")) deleteComment.mutate(cm.id);
                  }}
                  className="text-red-600 hover:underline"
                >
                  削除
                </button>
              )}
              <p className="whitespace-pre-wrap break-words">{cm.body}</p>
            </li>
          ))}
          {comments.data?.items.length === 0 && <li className="text-neutral-400">コメントなし</li>}
        </ul>
      )}
    </div>
  );
}
