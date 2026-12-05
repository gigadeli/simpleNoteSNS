import { describe, expect, it } from "vitest";
import { request, signUp } from "./helpers";

describe("GET /api/health", () => {
  it("DB につながれば ok を返す。ユーザー数・投稿数などの内部の件数は返さない", async () => {
    await signUp();
    const res = await request("/api/health");
    expect(res.status).toBe(200);
    const body = await res.json<Record<string, unknown>>();
    expect(Object.keys(body).sort()).toEqual(["now", "ok"]);
    expect(body.ok).toBe(true);
  });
});
