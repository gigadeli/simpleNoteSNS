import { env } from "cloudflare:test";
import type { Post, UserProfileResponse } from "@app/shared";
import { describe, expect, it } from "vitest";
import { postForm, postJson, request, signUp } from "./helpers";

async function createPost(cookie: string, body: string) {
  const res = await postForm(cookie, { body });
  expect(res.status).toBe(201);
  return res.json<Post>();
}

async function profile(id: string) {
  const res = await request(`/api/users/${id}`);
  expect(res.status).toBe(200);
  return res.json<UserProfileResponse>();
}

describe("GET /api/users/:id", () => {
  it("存在しないユーザーは 404", async () => {
    expect((await request("/api/users/NOPE")).status).toBe(404);
  });

  it("名前と、投稿・コメント・付けた/もらったリアクションの数を返す(status などは返さない)", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const a1 = await createPost(alice.cookie, "a1");
    await createPost(alice.cookie, "a2");
    const b1 = await createPost(bob.cookie, "b1");

    // bob が alice の投稿に2つ、alice が bob の投稿に1つリアクション
    for (const [postId, userId, emoji] of [
      [a1.id, bob.user.id, "👍"],
      [a1.id, bob.user.id, "🎉"],
      [b1.id, alice.user.id, "😂"],
    ] as const) {
      await env.DB.prepare(
        "INSERT INTO reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, ?, 0)",
      )
        .bind(postId, userId, emoji)
        .run();
    }
    expect(
      (await postJson(`/api/posts/${b1.id}/comments`, { body: "c" }, alice.cookie)).status,
    ).toBe(201);

    const p = await profile(alice.user.id);
    expect(p.user).toEqual({
      id: alice.user.id,
      name: alice.user.name,
      createdAt: expect.any(Number),
    });
    expect(p.counts).toEqual({ posts: 2, comments: 1, reactionsGiven: 1, reactionsReceived: 2 });
  });

  it("削除済みの投稿とコメント、削除済みの投稿へのリアクションは数えない", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const a1 = await createPost(alice.cookie, "a1");
    await env.DB.prepare(
      "INSERT INTO reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, '👍', 0)",
    )
      .bind(a1.id, bob.user.id)
      .run();
    await env.DB.prepare("UPDATE posts SET deleted_at = 1 WHERE id = ?").bind(a1.id).run();

    expect((await profile(alice.user.id)).counts).toEqual({
      posts: 0,
      comments: 0,
      reactionsGiven: 0,
      reactionsReceived: 0,
    });
    expect((await profile(bob.user.id)).counts.reactionsGiven).toBe(0);
  });
});

describe("インデックス(ユーザー詳細)", () => {
  it("コメントとリアクションは user_id のインデックスで数える(全件スキャンしない)", async () => {
    const plan = async (sql: string) =>
      (
        await env.DB.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind("x").all<{ detail: string }>()
      ).results
        .map((r) => r.detail)
        .join("\n");
    expect(
      await plan("SELECT count(*) FROM comments WHERE user_id = ? AND deleted_at IS NULL"),
    ).toContain("idx_comments_user");
    expect(await plan("SELECT count(*) FROM reactions WHERE user_id = ?")).toContain(
      "idx_reactions_user",
    );
  });
});
