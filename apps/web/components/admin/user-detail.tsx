"use client";
/**
 * ユーザーの詳細(フェーズ7): BAN の操作、痕跡(IP・端末・ブラウザ環境)、痕跡が重なる別のアカウント。
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi } from "@/lib/admin-api";
import { parseResponse } from "@/lib/fetcher";
import { Badge, ErrorMessage, formatDate } from "./ui";

type SignalKind = "device" | "ip" | "fp" | "ip_net";

export const SIGNAL_LABEL: Record<SignalKind, string> = {
  device: "端末 ID",
  ip: "IP",
  fp: "指紋",
  ip_net: "IP の範囲",
};

/** BAN するときに作る目印の選択肢。説明は「一致したときに何が起きるか」 */
const SIGNAL_OPTIONS: { kind: SignalKind; help: string; defaultOn: boolean }[] = [
  { kind: "device", help: "同じブラウザから作られたアカウントを自動で BAN", defaultOn: true },
  { kind: "ip", help: "7日間、同じ IP から新しく作られたアカウントを自動で BAN", defaultOn: true },
  { kind: "fp", help: "同じ環境のアカウントに「要確認」の印", defaultOn: true },
  { kind: "ip_net", help: "7日間、近い IP のアカウントに「要確認」の印", defaultOn: false },
];

/** flag_reason("auto_ban:device:Ringo1247" など)を読める形にする */
export function describeFlag(reason: string): { tone: "red" | "gray"; text: string } {
  const [type, kind, source] = reason.split(":");
  const label = SIGNAL_LABEL[kind as SignalKind] ?? kind;
  return type === "auto_ban"
    ? { tone: "red", text: `自動BAN（${source} と${label}が一致）` }
    : { tone: "gray", text: `要確認（${source} と${label}が一致）` };
}

export function UserDetail({
  user,
  onSelectUser,
}: {
  user: { id: string; name: string; status: "active" | "banned" };
  onSelectUser: (name: string) => void;
}) {
  const queryClient = useQueryClient();
  const [signals, setSignals] = useState<SignalKind[]>(
    SIGNAL_OPTIONS.filter((o) => o.defaultOn).map((o) => o.kind),
  );

  const detail = useQuery({
    queryKey: ["admin", "traces", user.id],
    queryFn: () => parseResponse(adminApi.users[":id"].traces.$get({ param: { id: user.id } })),
  });

  const setStatus = useMutation({
    mutationFn: (status: "active" | "banned") =>
      parseResponse(
        adminApi.users[":id"].$patch({
          param: { id: user.id },
          json: { status, signals: status === "banned" ? signals : [] },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin"] }),
  });

  return (
    <div className="space-y-4 bg-neutral-50 p-3">
      {/* BAN の操作 */}
      <div className="rounded border border-neutral-200 bg-white p-3">
        {user.status === "banned" ? (
          <button
            type="button"
            disabled={setStatus.isPending}
            onClick={() => {
              if (
                confirm(
                  `${user.name} の BAN を解除しますか？（このユーザーから作った目印も消えます）`,
                )
              ) {
                setStatus.mutate("active");
              }
            }}
            className="rounded border border-neutral-300 px-3 py-1 text-sm hover:bg-neutral-50"
          >
            BAN を解除
          </button>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-neutral-500">
              BAN
              と同時に、このユーザーの痕跡から「目印」を作れます。目印に一致した書き込みは、自動で
              BAN されるか、要確認の印が付きます。
            </p>
            {SIGNAL_OPTIONS.map((o) => (
              <label key={o.kind} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={signals.includes(o.kind)}
                  onChange={(e) =>
                    setSignals((s) =>
                      e.target.checked ? [...s, o.kind] : s.filter((k) => k !== o.kind),
                    )
                  }
                  className="mt-1"
                />
                <span>
                  <span className="font-bold">{SIGNAL_LABEL[o.kind]}</span>
                  <span className="ml-2 text-xs text-neutral-500">{o.help}</span>
                </span>
              </label>
            ))}
            <button
              type="button"
              disabled={setStatus.isPending}
              onClick={() => {
                if (confirm(`${user.name} を BAN しますか？`)) setStatus.mutate("banned");
              }}
              className="rounded bg-red-600 px-3 py-1 text-sm text-white hover:bg-red-700"
            >
              BAN する
            </button>
          </div>
        )}
      </div>

      {detail.error && <ErrorMessage error={detail.error} />}
      {detail.data && (
        <>
          {/* 痕跡が重なる別のアカウント */}
          <section>
            <h3 className="mb-1 text-xs font-bold text-neutral-500">
              痕跡が重なるアカウント（{detail.data.related.length}）
            </h3>
            {detail.data.related.length === 0 ? (
              <p className="text-xs text-neutral-500">ありません</p>
            ) : (
              <ul className="space-y-1">
                {detail.data.related.map((r) => (
                  <li key={r.user.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <button
                      type="button"
                      onClick={() => onSelectUser(r.user.name)}
                      className="font-bold text-sky-700 hover:underline"
                    >
                      {r.user.name}
                    </button>
                    {r.user.status === "banned" && <Badge tone="red">BAN</Badge>}
                    {r.matches.map((m) => (
                      <Badge key={m} tone={m === "device" || m === "ip" ? "red" : "gray"}>
                        {SIGNAL_LABEL[m]}
                      </Badge>
                    ))}
                    <span className="text-xs text-neutral-500">{formatDate(r.lastSeenAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 痕跡 */}
          <section>
            <h3 className="mb-1 text-xs font-bold text-neutral-500">
              痕跡（{detail.data.traces.length}）
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-neutral-500">
                  <tr>
                    <th className="p-1">IP</th>
                    <th className="p-1">国 / 事業者</th>
                    <th className="p-1">端末 ID</th>
                    <th className="p-1">指紋</th>
                    <th className="p-1">環境</th>
                    <th className="p-1 text-right">回数</th>
                    <th className="p-1">最初 / 最後</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.data.traces.map((t) => (
                    <tr key={t.id} className="border-t border-neutral-200 align-top">
                      <td className="p-1 font-mono">{t.ipMasked}</td>
                      <td className="p-1">
                        {t.country ?? "-"} / {t.asOrg ?? (t.asn ? `AS${t.asn}` : "-")}
                      </td>
                      <td className="p-1 font-mono">{t.deviceId?.slice(0, 8) ?? "-"}</td>
                      <td className="p-1 font-mono">{t.fpHash ?? "-"}</td>
                      <td className="max-w-xs p-1">
                        <div className="truncate" title={t.userAgent}>
                          {t.userAgent || "-"}
                        </div>
                        {t.client && (
                          <div
                            className="truncate text-neutral-500"
                            title={JSON.stringify(t.client)}
                          >
                            {[t.client.tz, t.client.screen, t.client.gl]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        )}
                      </td>
                      <td className="p-1 text-right tabular-nums">{t.hits}</td>
                      <td className="p-1 whitespace-nowrap">
                        {formatDate(t.firstSeenAt)}
                        <br />
                        {formatDate(t.lastSeenAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
