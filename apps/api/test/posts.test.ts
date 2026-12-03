import { env } from "cloudflare:test";
import type { Post, TimelineResponse } from "@app/shared";
import { ulid } from "ulid";
import { describe, expect, it } from "vitest";
import { fakeImage, postForm, postJson, request, signUp } from "./helpers";

async function createPost(cookie: string, body: string) {
  const res = await postForm(cookie, { body });
  expect(res.status).toBe(201);
  return res.json<Post>();
}

async function timeline(query = "", cookie?: string) {
  const res = await request(`/api/posts${query}`, cookie ? { headers: { cookie } } : {});
  expect(res.status).toBe(200);
  return res.json<TimelineResponse>();
}

describe("POST /api/posts", () => {
  it("未ログインでは 401", async () => {
    const res = await postJson("/api/posts", { body: "hello" }); // Cookie なし
    expect(res.status).toBe(401);
  });

  it("投稿すると 201 で投稿が返り、前後の空白は取り除かれる", async () => {
    const { cookie, user } = await signUp();
    const post = await createPost(cookie, "  こんにちは  ");
    expect(post.body).toBe("こんにちは");
    expect(post.author).toEqual({ id: user.id, name: user.name });
  });

  it("空白だけの本文は 400", async () => {
    const { cookie } = await signUp();
    const res = await postForm(cookie, { body: "   " });
    expect(res.status).toBe(400);
    const body = await res.json<{ error: string; issues: { path: string }[] }>();
    expect(body.error).toBe("validation_error");
    expect(body.issues[0]?.path).toBe("body");
  });

  it("200文字ちょうどは OK、201文字は 400(絵文字は1文字と数える)", async () => {
    const { cookie } = await signUp();
    expect((await postForm(cookie, { body: "👍".repeat(200) })).status).toBe(201);
    expect((await postForm(cookie, { body: "あ".repeat(201) })).status).toBe(400);
  });

  it("BAN されたユーザーは 403", async () => {
    const { cookie, user } = await signUp();
    await env.DB.prepare("UPDATE users SET status = 'banned' WHERE id = ?").bind(user.id).run();
    const res = await postForm(cookie, { body: "hello" });
    expect(res.status).toBe(403);
  });
});

describe("GET /api/posts", () => {
  it("新しい順に並ぶ", async () => {
    const { cookie } = await signUp();
    await createPost(cookie, "1つ目");
    await createPost(cookie, "2つ目");

    const { items } = await timeline();
    expect(items.map((p) => p.body)).toEqual(["2つ目", "1つ目"]);
  });

  it("カーソルで続きを取得でき、最後のページは nextCursor が null", async () => {
    // 投稿は1人 1分に5件までなので、5人で分けて投稿する
    const authors = await Promise.all([1, 2, 3, 4, 5].map(() => signUp()));
    for (let i = 1; i <= 25; i++) await createPost(authors[i % 5]!.cookie, `投稿${i}`);

    const page1 = await timeline("?limit=20");
    expect(page1.items).toHaveLength(20);
    expect(page1.items[0]?.body).toBe("投稿25");
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await timeline(`?limit=20&cursor=${page1.nextCursor}`);
    expect(page2.items.map((p) => p.body)).toEqual(["投稿5", "投稿4", "投稿3", "投稿2", "投稿1"]);
    expect(page2.nextCursor).toBeNull();
  });

  it("limit が範囲外なら 400", async () => {
    expect((await request("/api/posts?limit=0")).status).toBe(400);
    expect((await request("/api/posts?limit=51")).status).toBe(400);
  });

  it("myReactions には自分が付けたリアクションだけが入る", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const post = await createPost(alice.cookie, "hello");
    await env.DB.prepare(
      "INSERT INTO reactions (post_id, user_id, emoji, created_at) VALUES (?, ?, '👍', 0)",
    )
      .bind(post.id, bob.user.id)
      .run();

    expect((await timeline("", bob.cookie)).items[0]?.myReactions).toEqual(["👍"]);
    expect((await timeline("", alice.cookie)).items[0]?.myReactions).toEqual([]);
  });
});

describe("GET /api/posts の絞り込み", () => {
  it("mine=1 は自分の投稿だけ。誰か分からなければ0件", async () => {
    const alice = await signUp();
    const bob = await signUp();
    await createPost(alice.cookie, "alice の投稿");
    await createPost(bob.cookie, "bob の投稿");

    const { items } = await timeline("?mine=1", alice.cookie);
    expect(items.map((p) => p.body)).toEqual(["alice の投稿"]);
    expect((await timeline("?mine=1")).items).toEqual([]);
  });

  it("images=1 は画像付きの投稿だけ", async () => {
    const { cookie } = await signUp();
    await createPost(cookie, "文字だけ");
    const res = await postForm(cookie, { body: "画像あり", images: [{ bytes: fakeImage.webp() }] });
    expect(res.status).toBe(201);

    expect((await timeline("?images=1")).items.map((p) => p.body)).toEqual(["画像あり"]);
  });

  it("q は本文の部分一致。% と _ はただの文字として扱う", async () => {
    const { cookie } = await signUp();
    await createPost(cookie, "今日は晴れ");
    await createPost(cookie, "100%の確率");
    await createPost(cookie, "a_b");
    await createPost(cookie, "axb");

    expect((await timeline(`?q=${encodeURIComponent("晴れ")}`)).items.map((p) => p.body)).toEqual([
      "今日は晴れ",
    ]);
    expect((await timeline(`?q=${encodeURIComponent("%")}`)).items.map((p) => p.body)).toEqual([
      "100%の確率",
    ]);
    expect((await timeline("?q=a_b")).items.map((p) => p.body)).toEqual(["a_b"]);
    // 空白だけのキーワードは指定なしと同じ
    expect((await timeline("?q=%20%20")).items).toHaveLength(4);
  });

  it("period は投稿日時(ULID の時刻)で絞る", async () => {
    const { cookie, user } = await signUp();
    await createPost(cookie, "いま");
    const tenDaysAgo = Date.now() - 10 * 24 * 60 * 60 * 1000;
    await env.DB.prepare(
      "INSERT INTO posts (id, user_id, body, created_at) VALUES (?, ?, '10日前', ?)",
    )
      .bind(ulid(tenDaysAgo), user.id, tenDaysAgo)
      .run();

    expect((await timeline("?period=week")).items.map((p) => p.body)).toEqual(["いま"]);
    expect((await timeline("?period=month")).items.map((p) => p.body)).toEqual(["いま", "10日前"]);
    expect((await request("/api/posts?period=year")).status).toBe(400);
  });

  it("条件は組み合わせられ(AND)、カーソルでの続きも同じ条件で取れる", async () => {
    const alice = await signUp();
    const bob = await signUp();
    for (const n of [1, 2, 3]) await createPost(alice.cookie, `猫 ${n}`);
    await createPost(alice.cookie, "犬");
    await createPost(bob.cookie, "猫 bob");

    const page1 = await timeline(`?mine=1&q=${encodeURIComponent("猫")}&limit=2`, alice.cookie);
    expect(page1.items.map((p) => p.body)).toEqual(["猫 3", "猫 2"]);
    const page2 = await timeline(
      `?mine=1&q=${encodeURIComponent("猫")}&limit=2&cursor=${page1.nextCursor}`,
      alice.cookie,
    );
    expect(page2.items.map((p) => p.body)).toEqual(["猫 1"]);
    expect(page2.nextCursor).toBeNull();
  });
});

describe("DELETE /api/posts/:id", () => {
  it("自分の投稿は削除でき、タイムラインから消える", async () => {
    const { cookie } = await signUp();
    const post = await createPost(cookie, "消す");

    const res = await request(`/api/posts/${post.id}`, { method: "DELETE", headers: { cookie } });
    expect(res.status).toBe(204);
    expect((await timeline()).items).toHaveLength(0);

    // 論理削除なので行そのものは残っている
    const row = await env.DB.prepare("SELECT deleted_at FROM posts WHERE id = ?")
      .bind(post.id)
      .first<{ deleted_at: number | null }>();
    expect(row?.deleted_at).not.toBeNull();
  });

  it("他人の投稿は 403、存在しない投稿は 404", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const post = await createPost(alice.cookie, "alice の投稿");

    const forbidden = await request(`/api/posts/${post.id}`, {
      method: "DELETE",
      headers: { cookie: bob.cookie },
    });
    expect(forbidden.status).toBe(403);

    const missing = await request("/api/posts/nope", {
      method: "DELETE",
      headers: { cookie: alice.cookie },
    });
    expect(missing.status).toBe(404);
  });
});

describe("インデックス", () => {
  it("タイムラインのクエリは idx_posts_timeline を使う(全件スキャンしない)", async () => {
    const plan = await env.DB.prepare(
      "EXPLAIN QUERY PLAN SELECT * FROM posts WHERE deleted_at IS NULL AND id < ? ORDER BY id DESC LIMIT 21",
    )
      .bind("z")
      .all<{ detail: string }>();
    const details = plan.results.map((r) => r.detail).join("\n");
    expect(details).toContain("idx_posts_timeline");
    expect(details).not.toContain("USE TEMP B-TREE"); // 並べ替えのための一時領域を使っていない
  });
});
