"use client";
/**
 * 管理画面(/admin)。管理者用 Worker からだけ配信される。
 * タブ: ダッシュボード / 投稿 / ユーザー / BAN の目印 / 操作ログ
 */
import { useState } from "react";
import { Dashboard } from "@/components/admin/dashboard";
import { LogsPanel } from "@/components/admin/logs-panel";
import { PostsPanel } from "@/components/admin/posts-panel";
import { SignalsPanel } from "@/components/admin/signals-panel";
import { UsersPanel } from "@/components/admin/users-panel";

const TABS = [
  { id: "dashboard", label: "ダッシュボード" },
  { id: "posts", label: "投稿" },
  { id: "users", label: "ユーザー" },
  { id: "signals", label: "BAN の目印" },
  { id: "logs", label: "操作ログ" },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function AdminPage() {
  const [tab, setTab] = useState<TabId>("dashboard");
  const [userFilter, setUserFilter] = useState<{ id: string; name: string } | null>(null);

  return (
    <div>
      <div className="mb-4 flex gap-1 border-b border-neutral-300" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-2 text-sm ${
              tab === t.id
                ? "border-neutral-800 font-bold"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "dashboard" && <Dashboard />}
      {tab === "posts" && (
        <PostsPanel userFilter={userFilter} onClearUserFilter={() => setUserFilter(null)} />
      )}
      {tab === "users" && (
        <UsersPanel
          onShowPosts={(id, name) => {
            setUserFilter({ id, name });
            setTab("posts");
          }}
        />
      )}
      {tab === "signals" && <SignalsPanel />}
      {tab === "logs" && <LogsPanel />}
    </div>
  );
}
