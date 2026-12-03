import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { isUniqueViolation } from "../src/lib/db-errors";
import { generateUserName } from "../src/lib/names";
import { cookieFrom, randomIp, request, TURNSTILE } from "./helpers";

/** ユーザーを作るリクエスト(Turnstile のトークンと、テストごとに違う IP を付ける) */
const createSession = (headers: Record<string, string> = {}) =>
  request("/api/session", {
    method: "POST",
    headers: { "cf-connecting-ip": randomIp(), ...TURNSTILE, ...headers },
  });

describe("POST /api/session", () => {
  it("Cookie がなければユーザーを作り、セッション Cookie を発行する", async () => {
    const res = await createSession();
    expect(res.status).toBe(201);

    const body = await res.json<{ user: { name: string }; created: boolean }>();
    expect(body.created).toBe(true);
    expect(body.user.name).toMatch(/^[A-Za-z]+\d{4}$/);

    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/^__Host-sid=/);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain("Path=/");
  });

  it("DB にはトークンそのものではなくハッシュが保存される", async () => {
    const res = await createSession();
    const token = cookieFrom(res).split("=")[1]!;

    const row = await env.DB.prepare("SELECT token_hash FROM sessions").first<{
      token_hash: string;
    }>();
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/); // SHA-256 = 16進64文字
    expect(row!.token_hash).not.toBe(token);
  });

  it("有効な Cookie があれば、新しく作らず同じユーザーを返す(冪等)", async () => {
    const first = await createSession();
    const cookie = cookieFrom(first);
    const { user } = await first.json<{ user: { id: string } }>();

    const second = await request("/api/session", { method: "POST", headers: { cookie } });
    expect(second.status).toBe(200);
    const body = await second.json<{ user: { id: string }; created: boolean }>();
    expect(body.created).toBe(false);
    expect(body.user.id).toBe(user.id);

    const count = await env.DB.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>();
    expect(count!.n).toBe(1);
  });

  it("でたらめな Cookie は無視して、新しいユーザーを作る", async () => {
    const res = await createSession({ cookie: "__Host-sid=invalid-token" });
    expect(res.status).toBe(201);
  });
});

describe("GET /api/me", () => {
  it("Cookie がなければ 401", async () => {
    const res = await request("/api/me");
    expect(res.status).toBe(401);
  });

  it("セッションがあれば自分の情報を返す", async () => {
    const created = await createSession();
    const cookie = cookieFrom(created);
    const { user } = await created.json<{ user: { id: string; name: string } }>();

    const res = await request("/api/me", { headers: { cookie } });
    expect(res.status).toBe(200);
    const body = await res.json<{ user: { id: string; name: string } }>();
    expect(body.user).toMatchObject({ id: user.id, name: user.name });
  });

  it("期限切れのセッションは無効", async () => {
    const created = await createSession();
    const cookie = cookieFrom(created);
    await env.DB.prepare("UPDATE sessions SET expires_at = ?")
      .bind(Date.now() - 1)
      .run();

    const res = await request("/api/me", { headers: { cookie } });
    expect(res.status).toBe(401);
  });
});

describe("ユーザー名", () => {
  it("「単語 + 4桁の数字」の形になる", () => {
    for (let i = 0; i < 100; i++) {
      expect(generateUserName()).toMatch(/^[A-Z][A-Za-z]+\d{4}$/);
    }
  });

  it("同じ名前を2回入れると UNIQUE 制約違反になり、isUniqueViolation で判定できる", async () => {
    const insert = (id: string) =>
      env.DB.prepare(
        "INSERT INTO users (id, name, status, created_at, last_seen_at) VALUES (?, 'Tanuki0001', 'active', 0, 0)",
      )
        .bind(id)
        .run();

    await insert("u1");
    const err = await insert("u2").catch((e: unknown) => e);
    expect(isUniqueViolation(err, "users.name")).toBe(true);
    expect(isUniqueViolation(new Error("other"), "users.name")).toBe(false);
  });
});
