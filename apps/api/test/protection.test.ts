/**
 * フェーズ7: Turnstile・レート制限・CSRF のテスト
 */
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { app } from "../src/index";
import { FAILING_TURNSTILE_TOKEN } from "./fetch-mock";
import { postForm, randomIp, request, signUp } from "./helpers";

const session = (headers: Record<string, string>) =>
  request("/api/session", {
    method: "POST",
    headers: { "cf-connecting-ip": randomIp(), ...headers },
  });

describe("Turnstile", () => {
  it("ユーザー作成: トークンがなければ 400、検証に失敗したら 403", async () => {
    expect((await session({})).status).toBe(400);
    expect((await session({ "X-Turnstile-Token": FAILING_TURNSTILE_TOKEN })).status).toBe(403);
    const count = await env.DB.prepare("SELECT count(*) AS n FROM users").first<{ n: number }>();
    expect(count!.n).toBe(0);
  });

  it("投稿: トークンがなければ 400、検証に失敗したら 403", async () => {
    const { cookie } = await signUp();
    expect((await postForm(cookie, { body: "hi" }, { "X-Turnstile-Token": "" })).status).toBe(400);
    expect(
      (await postForm(cookie, { body: "hi" }, { "X-Turnstile-Token": FAILING_TURNSTILE_TOKEN }))
        .status,
    ).toBe(403);
  });

  it("シークレットキーがなければ 503(通さない)", async () => {
    const ctx = createExecutionContext();
    const res = await app.request(
      "http://localhost/api/session",
      {
        method: "POST",
        headers: { "X-Turnstile-Token": "test-token", origin: "http://localhost" },
      },
      { ...env, TURNSTILE_SECRET_KEY: "" },
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(503);
  });
});

describe("レート制限", () => {
  it("同じ IP からのユーザー作成は 1分に5人まで", async () => {
    const ip = randomIp();
    for (let i = 0; i < 5; i++) await signUp({ "cf-connecting-ip": ip });
    const res = await session({ "cf-connecting-ip": ip, "X-Turnstile-Token": "test-token" });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
  });

  it("投稿は 1人 1分に5件まで。ほかの人には影響しない", async () => {
    const alice = await signUp();
    const bob = await signUp();
    for (let i = 0; i < 5; i++) {
      expect((await postForm(alice.cookie, { body: `${i}` })).status).toBe(201);
    }
    expect((await postForm(alice.cookie, { body: "6件目" })).status).toBe(429);
    expect((await postForm(bob.cookie, { body: "bob" })).status).toBe(201);
  });
});

describe("CSRF", () => {
  it("別のサイトからのフォーム送信(multipart)は 403", async () => {
    const { cookie } = await signUp();
    const res = await postForm(cookie, { body: "hi" }, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
  });
});
