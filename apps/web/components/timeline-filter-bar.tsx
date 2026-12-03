"use client";
/**
 * タイムラインの絞り込み欄。
 * キーワード(Enter か「検索」で確定)、「自分の投稿」「画像付き」の切り替え、期間の選択。
 * 条件は親が URL に書き込む。この部品は今の条件を受け取って表示し、変更を親に伝えるだけ。
 */
import { MAX_SEARCH_LENGTH, TIMELINE_PERIODS, type TimelinePeriod } from "@app/shared";
import { hasTimelineFilter, PERIOD_LABELS, type TimelineFilter } from "@/lib/timeline-filter";

export function TimelineFilterBar({
  filter,
  onChange,
}: {
  filter: TimelineFilter;
  onChange: (next: TimelineFilter) => void;
}) {
  // 指定した項目だけを差し替え、undefined の項目はキーごと消す(URL に空の値を残さない)
  const set = (patch: Partial<TimelineFilter>) => {
    const next: Record<string, unknown> = { ...filter, ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    onChange(next as TimelineFilter);
  };

  return (
    <section aria-label="絞り込み" className="space-y-2 border-b border-neutral-200 px-4 py-3">
      {/* <search> は「検索の入力欄」を表す要素(role="search" と同じ意味) */}
      <search>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = new FormData(e.currentTarget).get("q")?.toString().trim();
            set({ q: q || undefined });
          }}
          className="flex gap-2"
        >
          {/* key に今のキーワードを渡し、戻るボタンなどで URL が変わったら入力欄も作り直して合わせる */}
          <input
            key={filter.q ?? ""}
            type="search"
            name="q"
            defaultValue={filter.q}
            maxLength={MAX_SEARCH_LENGTH}
            placeholder="本文で検索"
            aria-label="本文で検索"
            enterKeyHint="search"
            className="min-w-0 flex-1 rounded border border-neutral-300 px-3 py-1.5 text-sm focus:border-sky-700 focus:ring-2 focus:ring-sky-700/20 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded border border-neutral-950 px-3 py-1.5 text-sm font-bold hover:bg-neutral-100"
          >
            検索
          </button>
        </form>
      </search>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Toggle
          pressed={!!filter.mine}
          onClick={() => set({ mine: filter.mine ? undefined : true })}
        >
          自分の投稿
        </Toggle>
        <Toggle
          pressed={!!filter.images}
          onClick={() => set({ images: filter.images ? undefined : true })}
        >
          画像付き
        </Toggle>
        <select
          aria-label="期間"
          value={filter.period ?? ""}
          onChange={(e) => set({ period: (e.target.value || undefined) as TimelinePeriod })}
          className={`min-h-8 rounded border px-2 ${
            filter.period
              ? "border-neutral-950 bg-neutral-950 text-white"
              : "border-neutral-300 bg-white text-neutral-800"
          }`}
        >
          <option value="">すべての期間</option>
          {TIMELINE_PERIODS.map((p) => (
            <option key={p} value={p}>
              {PERIOD_LABELS[p]}
            </option>
          ))}
        </select>
        {hasTimelineFilter(filter) && (
          <button
            type="button"
            onClick={() => onChange({})}
            className="ml-auto min-h-8 px-1 text-neutral-950 underline underline-offset-2"
          >
            条件をクリア
          </button>
        )}
      </div>
    </section>
  );
}

/** 押すたびにオン・オフが切り替わるボタン。オンは黒地に白(リアクションの「押した状態」と同じ) */
function Toggle({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`min-h-8 rounded border px-3 ${
        pressed
          ? "border-neutral-950 bg-neutral-950 text-white"
          : "border-neutral-300 bg-white text-neutral-800 hover:bg-neutral-50"
      }`}
    >
      {children}
    </button>
  );
}
