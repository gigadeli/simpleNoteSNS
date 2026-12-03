/** 管理画面で使う小さな部品 */
import type { ReactNode } from "react";
import { errorCode } from "@/lib/fetcher";

export function formatDate(ms: number | null): string {
  return ms === null ? "-" : new Date(ms).toLocaleString("ja-JP");
}

export function ErrorMessage({ error }: { error: unknown }) {
  const code = errorCode(error);
  const message =
    code === "unauthorized" || code === "forbidden"
      ? "管理者としてログインしていません（Cloudflare Access の設定を確認してください）"
      : code === "admin_not_configured"
        ? "管理画面の設定（ACCESS_TEAM_DOMAIN / ACCESS_AUD）がされていません"
        : "読み込みに失敗しました";
  return <p className="rounded bg-red-50 p-3 text-sm text-red-700">{message}</p>;
}

export function SearchBox({
  placeholder,
  onSearch,
  defaultValue = "",
}: {
  placeholder: string;
  onSearch: (q: string) => void;
  defaultValue?: string;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const q = new FormData(e.currentTarget).get("q");
        onSearch(typeof q === "string" ? q.trim() : "");
      }}
      className="mb-3 flex gap-2"
    >
      <input
        name="q"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="flex-1 rounded border border-neutral-300 bg-white px-3 py-1.5 text-sm"
      />
      <button type="submit" className="rounded bg-neutral-800 px-4 py-1.5 text-sm text-white">
        検索
      </button>
    </form>
  );
}

export function LoadMore({
  hasNextPage,
  isFetching,
  onClick,
}: {
  hasNextPage: boolean;
  isFetching: boolean;
  onClick: () => void;
}) {
  if (!hasNextPage) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isFetching}
      className="mt-3 w-full rounded border border-neutral-300 bg-white py-2 text-sm hover:bg-neutral-50"
    >
      {isFetching ? "読み込み中…" : "さらに読み込む"}
    </button>
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone: "red" | "gray" | "green" }) {
  const color = {
    red: "bg-red-100 text-red-700",
    gray: "bg-neutral-200 text-neutral-600",
    green: "bg-green-100 text-green-700",
  }[tone];
  return <span className={`rounded px-1.5 py-0.5 text-xs ${color}`}>{children}</span>;
}
