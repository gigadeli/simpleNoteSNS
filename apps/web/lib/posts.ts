/**
 * 投稿まわりのデータ取得・更新(TanStack Query)。
 *
 * TanStack Query は「サーバーのデータのキャッシュ」を管理するライブラリ。
 * - useInfiniteQuery: ページごとに取得したデータを pages[] として持ち、続きを fetchNextPage() で取る
 * - useMutation: 投稿・削除などの更新。成功・失敗時にキャッシュを書き換えられる
 * キャッシュは queryKey(ここでは ["timeline"])で識別する。
 */
import { type Post, type TimelineResponse, TURNSTILE_HEADER } from "@app/shared";
import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { api } from "./api";
import { parseResponse } from "./fetcher";
import type { ResizedImage } from "./image-resize";
import { hasTimelineFilter, type TimelineFilter, toTimelineQuery } from "./timeline-filter";
import { getTurnstileToken } from "./turnstile";

/**
 * タイムラインのキャッシュは絞り込み条件ごとに別々に持つ: ["timeline", 条件]。
 * timelineKey は全部をまとめて指す前方一致用のキー
 */
export const timelineKey = ["timeline"] as const;
const timelineQueryKey = (filter: TimelineFilter) => [...timelineKey, filter] as const;
export type TimelineCache = InfiniteData<TimelineResponse, string | undefined>;

/** タイムラインのキャッシュ(どの条件のものでも)から、1件の投稿の「今の状態」を探す */
export function findPostInTimeline(queryClient: QueryClient, postId: string): Post | undefined {
  for (const [, data] of queryClient.getQueriesData<TimelineCache>({ queryKey: timelineKey })) {
    for (const page of data?.pages ?? []) {
      const found = page.items.find((p) => p.id === postId);
      if (found) return found;
    }
  }
  return undefined;
}

/**
 * タイムラインのキャッシュの中の、1件の投稿だけを書き換える。
 * リアクションやコメント数の更新で、タイムライン全体を取り直さずに済む。
 * 同じ投稿が複数の条件の一覧に入っていることがあるので、全部の一覧を書き換える
 */
export function updatePostInTimeline(
  queryClient: QueryClient,
  postId: string,
  update: (post: Post) => Post,
) {
  queryClient.setQueriesData<TimelineCache>({ queryKey: timelineKey }, (old) =>
    old
      ? {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.map((p) => (p.id === postId ? update(p) : p)),
          })),
        }
      : old,
  );
}

export function useTimeline(filter: TimelineFilter, options: { enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: timelineQueryKey(filter),
    // pageParam = カーソル。最初のページは undefined(最新から)
    queryFn: ({ pageParam }) =>
      parseResponse(
        api.api.posts.$get({
          query: { ...toTimelineQuery(filter), ...(pageParam && { cursor: pageParam }) },
        }),
      ),
    enabled: options.enabled,
    initialPageParam: undefined as string | undefined,
    // 次のページのカーソル。null/undefined を返すと hasNextPage が false になる
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export function useCreatePost() {
  const queryClient = useQueryClient();
  return useMutation({
    // multipart/form-data で送る。hc は form の値が配列なら、同じキーで1件ずつ append してくれる
    // 投稿の前に Turnstile のトークンを取る(フェーズ7)
    mutationFn: async (input: { body: string; images: ResizedImage[] }) =>
      parseResponse(
        api.api.posts.$post(
          {
            form: {
              body: input.body,
              "images[]": input.images.map((img) => img.file),
              "dims[]": input.images.map((img) => `${img.width}x${img.height}`),
            },
          },
          { headers: { [TURNSTILE_HEADER]: await getTurnstileToken("post") } },
        ),
      ),
    // 成功したら、再取得せずにキャッシュの先頭へ直接差し込む(リクエストを1回節約できる)
    onSuccess: (post) => {
      // 条件付きの一覧は、新しい投稿が条件に合うかをここでは判定しない(キーワードの一致など、
      // サーバーと同じ判定を二重に持たないため)。古いと印を付け、次に開いたときに取り直させる
      queryClient.invalidateQueries({
        queryKey: timelineKey,
        predicate: (q) => hasTimelineFilter((q.queryKey[1] ?? {}) as TimelineFilter),
      });
      queryClient.setQueryData<TimelineCache>(timelineQueryKey({}), (old) => {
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
      // どの条件の一覧からも消す。失敗したときに戻せるよう、全部の一覧の今の状態を取っておく
      const previous = queryClient.getQueriesData<TimelineCache>({ queryKey: timelineKey });
      queryClient.setQueriesData<TimelineCache>({ queryKey: timelineKey }, (old) =>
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
      for (const [key, data] of context?.previous ?? []) queryClient.setQueryData(key, data);
    },
  });
}

export type { Post };
