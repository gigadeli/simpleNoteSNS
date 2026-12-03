/**
 * コメントの取得・投稿・削除(TanStack Query)。
 * キャッシュのキーは ["comments", 投稿ID]。投稿ごとに別々にキャッシュされる。
 */
import type { CommentsResponse } from "@app/shared";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "./api";
import { parseResponse } from "./fetcher";
import { updatePostInTimeline } from "./posts";

export const commentsKey = (postId: string) => ["comments", postId] as const;
type CommentsCache = InfiniteData<CommentsResponse, string | undefined>;

/** enabled が true になるまで取得しない(コメント欄を開いたときに初めて読む) */
export function useComments(postId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: commentsKey(postId),
    queryFn: ({ pageParam }) =>
      parseResponse(
        api.api.posts[":id"].comments.$get({
          param: { id: postId },
          query: pageParam ? { cursor: pageParam } : {},
        }),
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled,
  });
}

export function useCreateComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      parseResponse(api.api.posts[":id"].comments.$post({ param: { id: postId }, json: { body } })),
    onSuccess: ({ comment, commentCount }) => {
      // コメントは古い順なので、最後のページの末尾に足す。
      // まだ続きのページがある(nextCursor がある)なら、続きを読んだときに出てくるので足さない
      queryClient.setQueryData<CommentsCache>(commentsKey(postId), (old) => {
        if (!old) return old;
        const pages = [...old.pages];
        const last = pages.at(-1);
        if (!last || last.nextCursor) return old;
        pages[pages.length - 1] = { ...last, items: [...last.items, comment] };
        return { ...old, pages };
      });
      updatePostInTimeline(queryClient, postId, (p) => ({ ...p, commentCount }));
    },
  });
}

export function useDeleteComment(postId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) =>
      parseResponse(api.api.comments[":id"].$delete({ param: { id: commentId } })),
    onSuccess: ({ commentCount }, commentId) => {
      queryClient.setQueryData<CommentsCache>(commentsKey(postId), (old) =>
        old
          ? {
              ...old,
              pages: old.pages.map((p) => ({
                ...p,
                items: p.items.filter((c) => c.id !== commentId),
              })),
            }
          : old,
      );
      updatePostInTimeline(queryClient, postId, (p) => ({ ...p, commentCount }));
    },
  });
}
