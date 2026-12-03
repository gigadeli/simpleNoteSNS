/**
 * タイムラインの絞り込み条件と、URL のクエリ文字列との変換。
 *
 * 条件は URL(/?mine=1&images=1&q=...&period=week)に持たせる。
 * こうすると、戻るボタンや再読み込みで条件が消えず、URL を送れば同じ一覧を見せられる。
 */
import { MAX_SEARCH_LENGTH, TIMELINE_PERIODS, type TimelinePeriod } from "@app/shared";

export type TimelineFilter = {
  mine?: true;
  images?: true;
  q?: string;
  period?: TimelinePeriod;
};

export const PERIOD_LABELS: Record<TimelinePeriod, string> = {
  day: "24時間以内",
  week: "1週間以内",
  month: "30日以内",
};

/**
 * URL のクエリ → 条件。知らない値は無視する(手で書き換えた URL でも壊れないように)。
 * 指定のない項目はキー自体を持たせない。TanStack Query のキーとして比べるときに、
 * { q: undefined } と {} が別物と扱われないようにするため
 */
export function parseTimelineFilter(params: URLSearchParams): TimelineFilter {
  const filter: TimelineFilter = {};
  if (params.get("mine") === "1") filter.mine = true;
  if (params.get("images") === "1") filter.images = true;
  const q = params.get("q")?.trim().slice(0, MAX_SEARCH_LENGTH);
  if (q) filter.q = q;
  const period = params.get("period");
  if (period && (TIMELINE_PERIODS as readonly string[]).includes(period))
    filter.period = period as TimelinePeriod;
  return filter;
}

/** 条件 → URL のクエリ(API にも画面の URL にもこの形で渡す) */
export function toTimelineQuery(filter: TimelineFilter) {
  return {
    ...(filter.mine && { mine: "1" as const }),
    ...(filter.images && { images: "1" as const }),
    ...(filter.q && { q: filter.q }),
    ...(filter.period && { period: filter.period }),
  };
}

export function hasTimelineFilter(filter: TimelineFilter) {
  return Object.keys(filter).length > 0;
}
