import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import type { Post, TimelineResponse } from "@app/shared";
import { sign } from "hono/jwt";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearJwksCache } from "../src/admin/access";
import adminApp from "../src/admin/index";
import { fakeImage, postForm, postJson, request, signUp } from "./helpers";

const TEAM = "https://myteam.cloudflareaccess.com";
const AUD = "test-aud-tag";

/** 管理者用 Worker にリクエストを送る。vars で環境変数を足せる */
async function adminRequest(
  path: string,
  init: RequestInit = {},
  vars: Record<string, string> = { ADMIN_DEV_EMAIL: "dev@localhost" },
  origin = "http://localhost",
) {
  const ctx = createExecutionContext();
  // 注意: テストの env には .dev.vars の値(ADMIN_DEV_EMAIL)も読み込まれている。
  // いったん消してから、テストごとに指定した値だけを入れる
  const testEnv = { ...env, ADMIN_DEV_EMAIL: undefined, ...vars };
  const res = await adminApp.request(`${origin}${path}`, init, testEnv, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

beforeEach(() => clearJwksCache());
afterEach(() => vi.restoreAllMocks());

describe("requireAdmin(Cloudflare Access の JWT 検証)", () => {
  /** テスト用の鍵ペアを作り、JWKS の取得をモックする */
  async function setupAccess() {
    const pair = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const meta = { kid: "test-key", alg: "RS256" };
    const privateJwk = { ...(await crypto.subtle.exportKey("jwk", pair.privateKey)), ...meta };
    const publicJwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), ...meta };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === `${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [publicJwk] });
      throw new Error(`unexpected fetch: ${url}`);
    });

    const now = Math.floor(Date.now() / 1000);
    const token = (claims: Record<string, unknown> = {}, key: object = privateJwk) =>
      sign(
        { iss: TEAM, aud: [AUD], email: "admin@example.com", iat: now, exp: now + 600, ...claims },
        key as Parameters<typeof sign>[1],
      );
    return { token, fetchSpy, meta };
  }

  const accessVars = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
  const withToken = (t: string): RequestInit => ({ headers: { "Cf-Access-Jwt-Assertion": t } });

  it("正しい JWT なら通る。JWKS は2回目からキャッシュを使う", async () => {
    const { token, fetchSpy } = await setupAccess();
    const t = await token();
    expect((await adminRequest("/api/admin/stats", withToken(t), accessVars)).status).toBe(200);
    expect((await adminRequest("/api/admin/stats", withToken(t), accessVars)).status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("JWT がなければ 401", async () => {
    await setupAccess();
    expect((await adminRequest("/api/admin/stats", {}, accessVars)).status).toBe(401);
  });

  it("aud が違う・期限切れ・iss が違う JWT は 403", async () => {
    const { token } = await setupAccess();
    const now = Math.floor(Date.now() / 1000);
    for (const claims of [
      { aud: ["other-app"] },
      { exp: now - 1 },
      { iss: "https://evil.cloudflareaccess.com" },
    ]) {
      const res = await adminRequest(
        "/api/admin/stats",
        withToken(await token(claims)),
        accessVars,
      );
      expect(res.status).toBe(403);
    }
  });

  it("別の鍵で署名された JWT は 403(同じ kid を名乗っても通らない)", async () => {
    const { token, meta } = await setupAccess();
    const other = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const forged = await token(
      {},
      { ...(await crypto.subtle.exportKey("jwk", other.privateKey)), ...meta },
    );
    expect((await adminRequest("/api/admin/stats", withToken(forged), accessVars)).status).toBe(
      403,
    );
  });

  it("設定がなければ 503(通さない)", async () => {
    expect((await adminRequest("/api/admin/stats", {}, {})).status).toBe(503);
  });

  it("ADMIN_DEV_EMAIL は localhost 以外からでは効かない", async () => {
    const res = await adminRequest(
      "/api/admin/stats",
      {},
      { ADMIN_DEV_EMAIL: "dev@localhost" },
      "https://simple-note-sns-admin.example.workers.dev",
    );
    expect(res.status).toBe(503);
  });

  it("JWT のメールアドレスが操作ログに残る", async () => {
    const { token } = await setupAccess();
    const { user } = await signUp();
    await adminRequest(
      `/api/admin/users/${user.id}`,
      {
        ...json("PATCH", { status: "banned" }),
        headers: { "content-type": "application/json", "Cf-Access-Jwt-Assertion": await token() },
      },
      accessVars,
    );
    const logs = await (await adminRequest("/api/admin/logs")).json<{
      items: { adminEmail: string }[];
    }>();
    expect(logs.items[0]?.adminEmail).toBe("admin@example.com");
  });
});

describe("ユーザー管理", () => {
  it("BAN すると投稿できなくなり、解除すると投稿できる。どちらもログに残る", async () => {
    const { cookie, user } = await signUp();

    const ban = await adminRequest(
      `/api/admin/users/${user.id}`,
      json("PATCH", { status: "banned" }),
    );
    expect(ban.status).toBe(200);
    expect((await postForm(cookie, { body: "BAN 中" })).status).toBe(403);

    await adminRequest(`/api/admin/users/${user.id}`, json("PATCH", { status: "active" }));
    expect((await postForm(cookie, { body: "解除後" })).status).toBe(201);

    const logs = await (await adminRequest("/api/admin/logs")).json<{
      items: { action: string; targetId: string; adminEmail: string }[];
    }>();
    expect(logs.items.map((l) => l.action)).toEqual(["unban_user", "ban_user"]);
    expect(logs.items[0]).toMatchObject({ targetId: user.id, adminEmail: "dev@localhost" });
  });

  it("一覧の postCount は、削除されていない投稿の数", async () => {
    const a = await signUp();
    const b = await signUp();
    await postForm(a.cookie, { body: "1" });
    const p2 = await (await postForm(a.cookie, { body: "2" })).json<Post>();
    await postForm(a.cookie, { body: "3" });
    await request(`/api/posts/${p2.id}`, { method: "DELETE", headers: { cookie: a.cookie } });

    const list = await (await adminRequest("/api/admin/users")).json<{
      items: { id: string; postCount: number }[];
    }>();
    const count = (id: string) => list.items.find((u) => u.id === id)?.postCount;
    expect(count(a.user.id)).toBe(2);
    expect(count(b.user.id)).toBe(0);
  });

  it("名前で部分一致検索でき、% は文字として扱われる", async () => {
    const { user } = await signUp();
    await signUp();
    const part = user.name.slice(1, 5);

    const hit = await (await adminRequest(`/api/admin/users?q=${part}`)).json<{
      items: { id: string; postCount: number }[];
    }>();
    expect(hit.items.map((u) => u.id)).toContain(user.id);

    // % がワイルドカードとして働くと全員がヒットしてしまう
    const pct = await (await adminRequest("/api/admin/users?q=%25")).json<{ items: unknown[] }>();
    expect(pct.items).toHaveLength(0);
  });

  it("存在しないユーザーは 404、不正な status は 400", async () => {
    expect(
      (await adminRequest("/api/admin/users/nope", json("PATCH", { status: "banned" }))).status,
    ).toBe(404);
    const { user } = await signUp();
    expect(
      (await adminRequest(`/api/admin/users/${user.id}`, json("PATCH", { status: "admin" })))
        .status,
    ).toBe(400);
  });
});

describe("投稿・コメント管理", () => {
  it("投稿を削除するとタイムラインから消え、R2 の画像も消え、ログに残る", async () => {
    const { cookie } = await signUp();
    const post = await (
      await postForm(cookie, { body: "消される", images: [{ bytes: fakeImage.webp() }] })
    ).json<Post>();

    const res = await adminRequest(`/api/admin/posts/${post.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);

    const tl = await (await request("/api/posts")).json<TimelineResponse>();
    expect(tl.items).toHaveLength(0);
    expect(await env.IMAGES.head(post.images[0]?.url.replace("/img/", "") ?? "")).toBeNull();

    // 管理画面の一覧には、削除済みとして残る
    const list = await (await adminRequest("/api/admin/posts")).json<{
      items: { id: string; deletedAt: number | null }[];
    }>();
    expect(list.items[0]).toMatchObject({ id: post.id });
    expect(list.items[0]?.deletedAt).not.toBeNull();

    // 2回目は 404
    expect((await adminRequest(`/api/admin/posts/${post.id}`, { method: "DELETE" })).status).toBe(
      404,
    );
  });

  it("コメントを削除するとコメント数も減る", async () => {
    const { cookie } = await signUp();
    const post = await (await postForm(cookie, { body: "p" })).json<Post>();
    const created = await (
      await postJson(`/api/posts/${post.id}/comments`, { body: "c" }, cookie)
    ).json<{ comment: { id: string } }>();

    const res = await adminRequest(`/api/admin/comments/${created.comment.id}`, {
      method: "DELETE",
    });
    expect(res.status).toBe(200);

    const tl = await (await request("/api/posts")).json<TimelineResponse>();
    expect(tl.items[0]?.commentCount).toBe(0);

    const comments = await (await adminRequest(`/api/admin/posts/${post.id}/comments`)).json<{
      items: { deletedAt: number | null }[];
    }>();
    expect(comments.items[0]?.deletedAt).not.toBeNull();
  });

  it("本文で検索できる", async () => {
    const { cookie } = await signUp();
    await postForm(cookie, { body: "りんごが好き" });
    await postForm(cookie, { body: "みかんが好き" });
    const res = await (
      await adminRequest(`/api/admin/posts?q=${encodeURIComponent("りんご")}`)
    ).json<{
      items: { body: string }[];
    }>();
    expect(res.items.map((p) => p.body)).toEqual(["りんごが好き"]);
  });

  it("stats の数字", async () => {
    const a = await signUp();
    const b = await signUp();
    await postForm(a.cookie, { body: "1" });
    await postForm(a.cookie, { body: "2" });
    await adminRequest(`/api/admin/users/${b.user.id}`, json("PATCH", { status: "banned" }));

    const stats = await (await adminRequest("/api/admin/stats")).json();
    expect(stats).toEqual({ users: 2, bannedUsers: 1, posts: 2, postsLast24h: 2, comments: 0 });
  });
});

describe("一般用 Worker との分離", () => {
  it("一般用 Worker には /api/admin がなく、/admin のページも 404", async () => {
    expect((await request("/api/admin/stats")).status).toBe(404);
    expect((await request("/admin")).status).toBe(404);
  });
});
