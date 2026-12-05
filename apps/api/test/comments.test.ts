import type { CommentsResponse, CreateCommentResponse, Post, TimelineResponse } from "@app/shared";
import { describe, expect, it } from "vitest";
import { postForm, postJson, request, signUp } from "./helpers";

async function newPost() {
  const author = await signUp();
  const res = await postForm(author.cookie, { body: "コメントしてね" });
  return { author, post: await res.json<Post>() };
}

async function comment(postId: string, body: string, cookie?: string) {
  return postJson(`/api/posts/${postId}/comments`, { body }, cookie);
}

async function list(postId: string, cursor?: string) {
  const res = await request(`/api/posts/${postId}/comments${cursor ? `?cursor=${cursor}` : ""}`);
  expect(res.status).toBe(200);
  return res.json<CommentsResponse>();
}

describe("POST /api/posts/:id/comments", () => {
  it("コメントすると 201 で返り、コメント数が増える", async () => {
    const { post } = await newPost();
    const me = await signUp();
    const res = await comment(post.id, "  いいね  ", me.cookie);
    expect(res.status).toBe(201);
    const body = await res.json<CreateCommentResponse>();
    expect(body.comment).toMatchObject({
      body: "いいね",
      postId: post.id,
      author: { id: me.user.id, name: me.user.name },
    });
    expect(body.commentCount).toBe(1);

    const tl = await (await request("/api/posts")).json<TimelineResponse>();
    expect(tl.items[0]?.commentCount).toBe(1);
  });

  it("空・201文字は 400、未ログインは 401、存在しない投稿は 404", async () => {
    const { post } = await newPost();
    const me = await signUp();
    expect((await comment(post.id, "   ", me.cookie)).status).toBe(400);
    expect((await comment(post.id, "あ".repeat(201), me.cookie)).status).toBe(400);
    expect((await comment(post.id, "hi")).status).toBe(401);
    expect((await comment("nope", "hi", me.cookie)).status).toBe(404);
  });
});

describe("GET /api/posts/:id/comments", () => {
  it("古い順に並び、カーソルで続きを取れる", async () => {
    const { post } = await newPost();
    // コメントは1人 1分に10件までなので、3人で分けて書く
    const authors = await Promise.all([1, 2, 3].map(() => signUp()));
    for (let i = 1; i <= 25; i++) await comment(post.id, `コメント${i}`, authors[i % 3]!.cookie);

    const page1 = await list(post.id);
    expect(page1.items).toHaveLength(20);
    expect(page1.items[0]?.body).toBe("コメント1");
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await list(post.id, page1.nextCursor ?? "");
    expect(page2.items.map((c) => c.body)).toEqual([
      "コメント21",
      "コメント22",
      "コメント23",
      "コメント24",
      "コメント25",
    ]);
    expect(page2.nextCursor).toBeNull();
  });

  it("削除された投稿のコメントは 404", async () => {
    const { author, post } = await newPost();
    const reader = await signUp();
    expect((await comment(post.id, "見えなくなる", reader.cookie)).status).toBe(201);
    const del = await request(`/api/posts/${post.id}`, {
      method: "DELETE",
      headers: { cookie: author.cookie },
    });
    expect(del.status).toBe(204);
    expect((await request(`/api/posts/${post.id}/comments`)).status).toBe(404);
  });
});

describe("DELETE /api/comments/:id", () => {
  it("自分のコメントは削除でき、一覧から消えてコメント数が減る", async () => {
    const { post } = await newPost();
    const me = await signUp();
    const created = await (await comment(post.id, "消す", me.cookie)).json<CreateCommentResponse>();
    await comment(post.id, "残す", me.cookie);

    const res = await request(`/api/comments/${created.comment.id}`, {
      method: "DELETE",
      headers: { cookie: me.cookie },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ commentCount: 1 });
    expect((await list(post.id)).items.map((c) => c.body)).toEqual(["残す"]);

    // 2回目は「もうない」ので 404(コメント数が二重に減ることはない)
    const again = await request(`/api/comments/${created.comment.id}`, {
      method: "DELETE",
      headers: { cookie: me.cookie },
    });
    expect(again.status).toBe(404);
  });

  it("他人のコメントは 403", async () => {
    const { post } = await newPost();
    const alice = await signUp();
    const bob = await signUp();
    const created = await (
      await comment(post.id, "alice", alice.cookie)
    ).json<CreateCommentResponse>();
    const res = await request(`/api/comments/${created.comment.id}`, {
      method: "DELETE",
      headers: { cookie: bob.cookie },
    });
    expect(res.status).toBe(403);
  });
});
