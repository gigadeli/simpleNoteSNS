import type { Post, ReactionState, TimelineResponse } from "@app/shared";
import { describe, expect, it } from "vitest";
import { postForm, request, signUp } from "./helpers";

async function newPost() {
  const author = await signUp();
  const res = await postForm(author.cookie, { body: "リアクションしてね" });
  return { author, post: await res.json<Post>() };
}

function react(method: "PUT" | "DELETE", postId: string, emoji: string, cookie?: string) {
  return request(`/api/posts/${postId}/reactions/${encodeURIComponent(emoji)}`, {
    method,
    headers: cookie ? { cookie } : {},
  });
}

describe("PUT /api/posts/:id/reactions/:emoji", () => {
  it("付けると数が 1 になり、myReactions に入る", async () => {
    const { post } = await newPost();
    const me = await signUp();
    const res = await react("PUT", post.id, "👍", me.cookie);
    expect(res.status).toBe(200);
    expect(await res.json<ReactionState>()).toEqual({
      reactionCounts: { "👍": 1 },
      myReactions: ["👍"],
    });
  });

  it("同じ人が2回付けても 1 のまま(冪等)", async () => {
    const { post } = await newPost();
    const me = await signUp();
    await react("PUT", post.id, "👍", me.cookie);
    const res = await react("PUT", post.id, "👍", me.cookie);
    expect((await res.json<ReactionState>()).reactionCounts).toEqual({ "👍": 1 });
  });

  it("同時に5人が付けても、数がずれない", async () => {
    const { post } = await newPost();
    const users = await Promise.all([1, 2, 3, 4, 5].map(() => signUp()));
    await Promise.all(users.map((u) => react("PUT", post.id, "🎉", u.cookie)));

    const tl = await (await request("/api/posts")).json<TimelineResponse>();
    expect(tl.items[0]?.reactionCounts).toEqual({ "🎉": 5 });
  });

  it("決められた絵文字以外は 400、未ログインは 401、存在しない投稿は 404", async () => {
    const { post } = await newPost();
    const me = await signUp();
    expect((await react("PUT", post.id, "💩", me.cookie)).status).toBe(400);
    expect((await react("PUT", post.id, "👍")).status).toBe(401);
    expect((await react("PUT", "nope", "👍", me.cookie)).status).toBe(404);
  });
});

describe("DELETE /api/posts/:id/reactions/:emoji", () => {
  it("外すと数が減り、0 になった絵文字は消える", async () => {
    const { post } = await newPost();
    const alice = await signUp();
    const bob = await signUp();
    await react("PUT", post.id, "❤️", alice.cookie);
    await react("PUT", post.id, "❤️", bob.cookie);
    await react("PUT", post.id, "😂", alice.cookie);

    const res1 = await react("DELETE", post.id, "❤️", alice.cookie);
    expect(await res1.json<ReactionState>()).toEqual({
      reactionCounts: { "❤️": 1, "😂": 1 },
      myReactions: ["😂"],
    });

    const res2 = await react("DELETE", post.id, "😂", alice.cookie);
    expect((await res2.json<ReactionState>()).reactionCounts).toEqual({ "❤️": 1 });
  });

  it("付けていないリアクションを外しても何も起きない(冪等)", async () => {
    const { post } = await newPost();
    const me = await signUp();
    const res = await react("DELETE", post.id, "👍", me.cookie);
    expect(res.status).toBe(200);
    expect((await res.json<ReactionState>()).reactionCounts).toEqual({});
  });
});

describe("タイムラインへの反映", () => {
  it("reactionCounts は全員分、myReactions は見ている人の分", async () => {
    const { author, post } = await newPost();
    const fan = await signUp();
    await react("PUT", post.id, "👍", fan.cookie);
    await react("PUT", post.id, "🎉", fan.cookie);

    const asFan = await (
      await request("/api/posts", { headers: { cookie: fan.cookie } })
    ).json<TimelineResponse>();
    expect(asFan.items[0]?.reactionCounts).toEqual({ "👍": 1, "🎉": 1 });
    expect(asFan.items[0]?.myReactions.sort()).toEqual(["🎉", "👍"].sort());

    const asAuthor = await (
      await request("/api/posts", { headers: { cookie: author.cookie } })
    ).json<TimelineResponse>();
    expect(asAuthor.items[0]?.myReactions).toEqual([]);
  });
});
