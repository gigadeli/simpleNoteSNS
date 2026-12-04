/**
 * ユーザー詳細の取得(TanStack Query)。キーは ["user", id]。
 */
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { parseResponse } from "./fetcher";

export function useUserProfile(id: string | null) {
  return useQuery({
    queryKey: ["user", id],
    queryFn: () => parseResponse(api.api.users[":id"].$get({ param: { id: id ?? "" } })),
    enabled: !!id,
    // 件数は少し古くても困らないので、30秒は取り直さない(行き来するたびに数えさせない)
    staleTime: 30_000,
  });
}

/** ユーザー詳細ページの URL。静的書き出しでは /user/[id] のような動的なパスを作れないので、クエリで渡す */
export function userHref(id: string) {
  return `/user?id=${encodeURIComponent(id)}`;
}
