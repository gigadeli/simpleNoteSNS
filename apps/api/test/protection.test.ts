/**
 * フェーズ7: レート制限・CSRF のテスト
 */
import { describe, expect, it } from "vitest";
import { postForm, randomIp, request, signUp } from "./helpers";

const session = (headers: Record<string, string>) =>
  request("/api/session", {
    method: "POST",
    headers: { "cf-connecting-ip": randomIp(), ...headers },
  });

describe("レート制限", () => {
  it("同じ IP からのユーザー作成は 1分に5人まで", async () => {
    const ip = randomIp();
    for (let i = 0; i < 5; i++) await signUp({ "cf-connecting-ip": ip });
    const res = await session({ "cf-connecting-ip": ip });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
  });

  it("IPv6 は /64 単位で数える(末尾を変えても、同じ接続元として 6人目で 429)", async () => {
    const prefix = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}:1`;
    for (let i = 1; i <= 5; i++) await signUp({ "cf-connecting-ip": `${prefix}::${i}` });
    const res = await session({ "cf-connecting-ip": `${prefix}::abcd` });
    expect(res.status).toBe(429);
    // 別の /64 からは作れる
    expect((await session({ "cf-connecting-ip": `${prefix.slice(0, -1)}2::1` })).status).toBe(201);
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
