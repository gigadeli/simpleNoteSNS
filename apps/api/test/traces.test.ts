/**
 * フェーズ7: 痕跡の記録と、BAN の目印による自動 BAN・要確認の印のテスト
 */
import {
  createExecutionContext,
  createScheduledController,
  env,
  waitOnExecutionContext,
} from "cloudflare:test";
import { CLIENT_INFO_HEADER, type ClientInfo, DEVICE_ID_HEADER } from "@app/shared";
import { describe, expect, it } from "vitest";
import adminApp from "../src/admin/index";
import { scheduled, TRACE_RETENTION_MS } from "../src/lib/cleanup";
import { canonicalIp, ipNetwork, rateLimitIpKey } from "../src/lib/trace";
import { postForm, randomIp, request, signUp } from "./helpers";

async function admin(path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  const res = await adminApp.request(
    `http://localhost${path}`,
    init,
    { ...env, ADMIN_DEV_EMAIL: "dev@localhost" },
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return res;
}

const ban = (userId: string, signals: string[]) =>
  admin(`/api/admin/users/${userId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "banned", signals }),
  });

const unban = (userId: string) =>
  admin(`/api/admin/users/${userId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ status: "active" }),
  });

const CLIENT: ClientInfo = {
  tz: "Asia/Tokyo",
  langs: "ja,en-US",
  screen: "1920x1080x24",
  dpr: 1,
  platform: "Windows",
  cores: 8,
  mem: 8,
  touch: 0,
  canvas: "abc123",
  gl: "ANGLE (NVIDIA GeForce RTX 3060)",
};

/** ブラウザから来たのと同じヘッダー一式 */
function browser(
  opts: { ip?: string; device?: string; client?: ClientInfo; ua?: string } = {},
): Record<string, string> {
  return {
    "cf-connecting-ip": opts.ip ?? randomIp(),
    "user-agent": opts.ua ?? "Mozilla/5.0 (Windows NT 10.0) Chrome/140",
    "accept-language": "ja,en-US;q=0.9",
    [DEVICE_ID_HEADER]: opts.device ?? crypto.randomUUID(),
    [CLIENT_INFO_HEADER]: encodeURIComponent(JSON.stringify(opts.client ?? CLIENT)),
  };
}

type UserRow = { status: string; flag_reason: string | null };
const userRow = (id: string) =>
  env.DB.prepare("SELECT status, flag_reason FROM users WHERE id = ?").bind(id).first<UserRow>();

describe("ipNetwork", () => {
  it("IPv4 は /24、IPv6 は /48 にまとめ、表示用は末尾を伏せる", () => {
    expect(ipNetwork("203.0.113.45")).toEqual({ net: "203.0.113.0/24", masked: "203.0.113.*" });
    expect(ipNetwork("2001:db8:1:2::abc")).toEqual({
      net: "2001:0db8:0001::/48",
      masked: "2001:0db8:0001:*",
    });
    // 省略の仕方が違っても、同じネットワークになる
    expect(ipNetwork("2001:0db8:0001:ffff:0:0:0:1").net).toBe(ipNetwork("2001:db8:1::9").net);
  });
});

describe("canonicalIp / rateLimitIpKey", () => {
  it("IPv6 の書き方を1つにそろえる(RFC 5952)。IPv4 はそのまま", () => {
    for (const ip of ["2001:DB8::1", "2001:0db8:0:0:0:0:0:1", "2001:db8:0::0:1"]) {
      expect(canonicalIp(ip)).toBe("2001:db8::1");
    }
    // 0 の並びが2か所あれば長いほうを、同じ長さなら先のほうを :: にする
    expect(canonicalIp("2001:0:0:1:0:0:0:1")).toBe("2001:0:0:1::1");
    expect(canonicalIp("2001:db8:0:0:1:0:0:1")).toBe("2001:db8::1:0:0:1");
    // 0 が1つだけなら省かない
    expect(canonicalIp("2001:db8:0:1:1:1:1:1")).toBe("2001:db8:0:1:1:1:1:1");
    expect(canonicalIp("::")).toBe("::");
    expect(canonicalIp("203.0.113.5")).toBe("203.0.113.5");
  });

  it("レート制限のキーは、IPv6 なら /64 にまとめる", () => {
    expect(rateLimitIpKey("2001:db8:1:2::aaaa")).toBe(rateLimitIpKey("2001:db8:1:2:ffff::1"));
    expect(rateLimitIpKey("2001:db8:1:2::1")).not.toBe(rateLimitIpKey("2001:db8:1:3::1"));
    expect(rateLimitIpKey("203.0.113.5")).toBe("203.0.113.5");
  });
});

describe("痕跡の記録", () => {
  it("ユーザー作成時に記録される。IP はそのまま保存しない", async () => {
    const device = crypto.randomUUID();
    const { user } = await signUp(browser({ ip: "203.0.113.45", device }));

    const row = await env.DB.prepare("SELECT * FROM user_traces WHERE user_id = ?")
      .bind(user.id)
      .first<Record<string, unknown>>();
    expect(row).toMatchObject({
      ip_masked: "203.0.113.*",
      device_id: device,
      accept_language: "ja,en-US;q=0.9",
      hits: 1,
    });
    expect(row?.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.fp_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.parse(String(row?.client))).toMatchObject({ tz: "Asia/Tokyo" });
    // どの列にも生の IP が入っていない
    expect(JSON.stringify(row)).not.toContain("203.0.113.45");
  });

  it("同じ環境からの書き込みは、行を増やさず hits を増やす。環境が変われば別の行", async () => {
    const headers = browser({ ip: "203.0.113.60" });
    const { user, cookie } = await signUp(headers);
    await postForm(cookie, { body: "1" }, headers);
    await postForm(cookie, { body: "2" }, headers);
    await postForm(cookie, { body: "3" }, { ...headers, "cf-connecting-ip": "198.51.100.7" });

    const { results } = await env.DB.prepare(
      "SELECT ip_masked, hits FROM user_traces WHERE user_id = ? ORDER BY first_seen_at",
    )
      .bind(user.id)
      .all();
    expect(results).toEqual([
      { ip_masked: "203.0.113.*", hits: 3 },
      { ip_masked: "198.51.100.*", hits: 1 },
    ]);
  });

  it("壊れた X-Client-Info や端末 ID は無視する(エラーにしない)", async () => {
    const { user } = await signUp({
      ...browser(),
      [DEVICE_ID_HEADER]: "not-a-uuid",
      [CLIENT_INFO_HEADER]: "%%%",
    });
    const row = await env.DB.prepare("SELECT device_id, fp_hash FROM user_traces WHERE user_id = ?")
      .bind(user.id)
      .first();
    expect(row).toEqual({ device_id: null, fp_hash: null });
  });
});

describe("BAN の目印", () => {
  it("端末 ID: BAN した人が同じブラウザで作り直すと、作った直後に自動で BAN される", async () => {
    const device = crypto.randomUUID();
    const bad = await signUp(browser({ device }));
    expect((await ban(bad.user.id, ["device"])).status).toBe(200);

    // Cookie を消して作り直した(IP も変えた)
    const again = await signUp(browser({ device, ip: "198.51.100.1" }));
    expect(await userRow(again.user.id)).toEqual({
      status: "banned",
      flag_reason: `auto_ban:device:${bad.user.name}`,
    });
    const res = await postForm(again.cookie, { body: "また来た" });
    expect(res.status).toBe(403);

    // 自動 BAN は system の操作としてログに残る
    const log = await env.DB.prepare(
      "SELECT admin_email, action FROM admin_logs WHERE target_id = ?",
    )
      .bind(again.user.id)
      .first();
    expect(log).toEqual({ admin_email: "system", action: "auto_ban" });
  });

  it("IP: 後から作られたアカウントは自動 BAN、前からいる人は要確認の印だけ", async () => {
    const ip = "203.0.113.99";
    const oldUser = await signUp(browser({ ip: "192.0.2.1" }));
    const bad = await signUp(browser({ ip }));
    await ban(bad.user.id, ["ip"]);

    // 前からいる人が、同じ IP(携帯回線の共有など)から投稿した
    const res = await postForm(oldUser.cookie, { body: "普通の人" }, browser({ ip }));
    expect(res.status).toBe(201);
    expect(await userRow(oldUser.user.id)).toEqual({
      status: "active",
      flag_reason: `suspect:ip:${bad.user.name}`,
    });

    // BAN の後に、同じ IP から新しく作られたアカウント
    const fresh = await signUp(browser({ ip }));
    expect((await userRow(fresh.user.id))?.status).toBe("banned");
  });

  it("指紋だけの一致は、要確認の印だけ(同じ機種の別人がありうる)", async () => {
    const bad = await signUp(browser({ ip: "192.0.2.10" }));
    await ban(bad.user.id, ["fp"]);

    const other = await signUp(browser({ ip: "198.51.100.20" })); // 端末 ID と IP は違う
    expect(await userRow(other.user.id)).toEqual({
      status: "active",
      flag_reason: `suspect:fp:${bad.user.name}`,
    });
    expect((await postForm(other.cookie, { body: "書ける" })).status).toBe(201);
  });

  it("BAN を解除すると目印も消え、同じ端末から作っても BAN されない", async () => {
    const device = crypto.randomUUID();
    const bad = await signUp(browser({ device }));
    const res = await ban(bad.user.id, ["device", "ip", "fp", "ip_net"]);
    expect(await res.json()).toMatchObject({ signalCount: 4 });

    const unbanned = await unban(bad.user.id);
    expect(await unbanned.json()).toMatchObject({ signalCount: 0 });

    const again = await signUp(browser({ device }));
    expect(await userRow(again.user.id)).toEqual({ status: "active", flag_reason: null });
  });

  it("目印を選ばずに BAN したら、目印は作られない", async () => {
    const device = crypto.randomUUID();
    const bad = await signUp(browser({ device }));
    await ban(bad.user.id, []);
    const again = await signUp(browser({ device }));
    expect((await userRow(again.user.id))?.status).toBe("active");
  });

  it("コメントでも照合される(既存のアカウントでも、端末 ID が一致したら BAN)", async () => {
    const device = crypto.randomUUID();
    const writer = await signUp();
    const post = await (await postForm(writer.cookie, { body: "post" })).json<{ id: string }>();
    const me = await signUp(browser({ ip: "192.0.2.50" }));
    const bad = await signUp(browser({ device }));
    await ban(bad.user.id, ["device"]);

    const comment = (headers: Record<string, string>) =>
      request(`/api/posts/${post.id}/comments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: me.cookie, ...headers },
        body: JSON.stringify({ body: "hi" }),
      });
    expect((await comment(browser({ ip: "192.0.2.50" }))).status).toBe(201);
    // BAN された端末から書き込んだ
    expect((await comment(browser({ ip: "192.0.2.50", device }))).status).toBe(403);
    expect((await userRow(me.user.id))?.status).toBe("banned");
  });
});

describe("管理 API(痕跡)", () => {
  it("痕跡と、痕跡が重なる別のアカウントを、強い一致から順に返す", async () => {
    const device = crypto.randomUUID();
    const target = await signUp(browser({ device, ip: "203.0.113.1" }));
    const sameDevice = await signUp(browser({ device, ip: "198.51.100.1" }));
    const sameNet = await signUp(
      browser({ ip: "203.0.113.200", client: { ...CLIENT, screen: "390x844x24" } }),
    );
    await signUp(browser({ ip: "192.0.2.1", client: { ...CLIENT, tz: "UTC" } })); // 無関係

    const res = await admin(`/api/admin/users/${target.user.id}/traces`);
    const body = await res.json<{
      traces: { ipMasked: string }[];
      related: { user: { id: string }; matches: string[] }[];
    }>();
    expect(body.traces).toHaveLength(1);
    expect(body.traces[0]?.ipMasked).toBe("203.0.113.*");
    expect(body.related.map((r) => r.user.id)).toEqual([sameDevice.user.id, sameNet.user.id]);
    expect(body.related[0]?.matches).toEqual(expect.arrayContaining(["device", "fp"]));
    expect(body.related[1]?.matches).toEqual(["ip_net"]);
  });

  it("IP アドレスで検索でき、印の付いたユーザーだけに絞り込める", async () => {
    const a = await signUp(browser({ ip: "203.0.113.77" }));
    await signUp(browser({ ip: "203.0.113.78" }));
    const found = await (await admin("/api/admin/users?ip=203.0.113.77")).json<{
      items: { id: string }[];
    }>();
    expect(found.items.map((u) => u.id)).toEqual([a.user.id]);

    // IPv6 は、管理者が別の書き方で入力しても見つかる
    const v6 = await signUp(browser({ ip: "2001:db8:5::7" }));
    const byV6 = await (
      await admin(`/api/admin/users?ip=${encodeURIComponent("2001:0DB8:0005:0:0:0:0:0007")}`)
    ).json<{ items: { id: string }[] }>();
    expect(byV6.items.map((u) => u.id)).toEqual([v6.user.id]);

    await env.DB.prepare("UPDATE users SET flag_reason = 'suspect:fp:x' WHERE id = ?")
      .bind(a.user.id)
      .run();
    const flagged = await (await admin("/api/admin/users?flagged=1")).json<{
      items: { id: string; flagReason: string }[];
    }>();
    expect(flagged.items).toEqual([expect.objectContaining({ id: a.user.id })]);
  });

  it("目印の一覧と削除。削除はログに残る", async () => {
    const bad = await signUp(browser());
    await ban(bad.user.id, ["device", "ip"]);
    const list = await (await admin("/api/admin/signals")).json<{
      items: { id: string; kind: string; source: { name: string } }[];
    }>();
    expect(list.items.map((s) => s.kind).sort()).toEqual(["device", "ip"]);
    expect(list.items[0]?.source.name).toBe(bad.user.name);

    const id = list.items[0]?.id ?? "";
    expect((await admin(`/api/admin/signals/${id}`, { method: "DELETE" })).status).toBe(204);
    expect((await admin(`/api/admin/signals/${id}`, { method: "DELETE" })).status).toBe(404);
    const log = await env.DB.prepare("SELECT action FROM admin_logs WHERE target_id = ?")
      .bind(id)
      .first();
    expect(log).toEqual({ action: "delete_signal" });
  });
});

describe("定期実行(scheduled)", () => {
  it("古い痕跡と期限切れの目印を消す。BAN 中のユーザーの痕跡は残す", async () => {
    const active = await signUp(browser());
    const banned = await signUp(browser());
    await ban(banned.user.id, ["ip", "device"]);
    const old = Date.now() - TRACE_RETENTION_MS - 1000;
    await env.DB.prepare("UPDATE user_traces SET last_seen_at = ?").bind(old).run();
    await env.DB.prepare("UPDATE ban_signals SET expires_at = ? WHERE kind = 'ip'")
      .bind(Date.now() - 1)
      .run();

    await scheduled(createScheduledController(), env);

    const traces = await env.DB.prepare("SELECT user_id FROM user_traces").all();
    expect(traces.results).toEqual([{ user_id: banned.user.id }]);
    const signals = await env.DB.prepare("SELECT kind FROM ban_signals").all();
    expect(signals.results).toEqual([{ kind: "device" }]);
    expect(active.user.id).toBeTruthy();
  });
});
