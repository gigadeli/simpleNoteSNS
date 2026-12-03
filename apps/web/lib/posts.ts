/**
 * 投稿まわりのデータ取得・更新(TanStack Query)。
 *
 * TanStack Query は「サーバーのデータのキャッシュ」を管理するライブラリ。
 * - useInfiniteQuery: ページごとに取得したデータを pages[] として持ち、続きを fetchNextPage() で取る
 * - useMutation: 投稿・削除などの更新。成功・失敗時にキャッシュを書き換えられる
 * キャッシュは queryKey(ここでは ["timeline"])で識別する。
 */
import type { Post, TimelineResponse } from "@app/shared";
import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "./api";
import { parseResponse } from "./fetcher";
import type { ResizedImage } from "./image-resize";

export const timelineKey = ["timeline"] as const;
type TimelineCache = InfiniteData<TimelineResponse, string | undefined>;

export function useTimeline() {
  return useInfiniteQuery({
    queryKey: timelineKey,
    // pageParam = カーソル。最初のページは undefined(最新から)
    queryFn: ({ pageParam }) =>
      parseResponse(api.api.posts.$get({ query: pageParam ? { cursor: pageParam } : {} })),
    initialPageParam: undefined as string | undefined,
    // 次のページのカーソル。null/undefined を返すと hasNextPage が false になる
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    // multipart/form-data で送る。hc は form の値が配列なら、同じキーで1件ずつ append してくれる
    mutationFn: (input: { body: string; images: ResizedImage[] }) =>
      parseResponse(
        api.api.posts.$post({
          form: {
            body: input.body,
            "images[]": input.images.map((img) => img.file),
            "dims[]": input.images.map((img) => `${img.width}x${img.height}`),
          },
        }),
      ),
    // 成功したら、再取得せずにキャッシュの先頭へ直接差し込む(リクエストを1回節約できる)
    onSuccess: (post) => {
      queryClient.setQueryData<TimelineCache>(timelineKey, (old) => {
        if (!old) return old; // まだタイムラインを開いていなければ何もしない(開いたときに取得される)
        const [first, ...rest] = old.pages;
        if (!first) return old;
        return { ...old, pages: [{ ...first, items: [post, ...first.items] }, ...rest] };
      });
    },
  });
}

export function useDeletePost() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => parseResponse(api.api.posts[":id"].$delete({ param: { id } })),
    // 楽観的更新: サーバーの返事を待たずに画面から消す。失敗したら元に戻す
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: timelineKey }); // 取得中のデータで上書きされないように
      const previous = queryClient.getQueryData<TimelineCache>(timelineKey);
      queryClient.setQueryData<TimelineCache>(timelineKey, (old) =>
        old
          ? {
              ...old,
              pages: old.pages.map((p) => ({ ...p, items: p.items.filter((x) => x.id !== id) })),
            }
          : old,
      );
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) queryClient.setQueryData(timelineKey, context.previous);
    },
  });
}

export type { Post };
