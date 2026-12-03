import { env } from "cloudflare:test";
import type { Post, TimelineResponse } from "@app/shared";
import { describe, expect, it } from "vitest";
import { fakeImage, postForm, request, signUp } from "./helpers";

describe("POST /api/posts(画像あり)", () => {
  it("WebP と JPEG を1枚ずつ保存し、R2 と post_images に入る", async () => {
    const { cookie } = await signUp();
    const res = await postForm(cookie, {
      body: "画像つき",
      images: [
        { bytes: fakeImage.webp(), dims: "1200x900" },
        { bytes: fakeImage.jpeg(), type: "image/jpeg", dims: "800x1600" },
      ],
    });
    expect(res.status).toBe(201);
    const post = await res.json<Post>();

    expect(post.images).toHaveLength(2);
    expect(post.images[0]).toMatchObject({ width: 1200, height: 900 });
    expect(post.images[0]?.url).toMatch(/^\/img\/posts\/[0-9A-Z]{26}\/[0-9A-Z]{26}\.webp$/);
    expect(post.images[1]?.url).toMatch(/\.jpg$/);

    // R2 に保存され、Content-Type はマジックバイトから判定した値になっている
    const key = post.images[1]?.url.replace("/img/", "") ?? "";
    const obj = await env.IMAGES.head(key);
    expect(obj?.httpMetadata?.contentType).toBe("image/jpeg");

    // タイムラインにも position 順で出る
    const tl = await (await request("/api/posts")).json<TimelineResponse>();
    expect(tl.items[0]?.images.map((i) => i.width)).toEqual([1200, 800]);
  });

  it("画像があれば本文は空でもよい", async () => {
    const { cookie } = await signUp();
    const res = await postForm(cookie, { body: "", images: [{ bytes: fakeImage.webp() }] });
    expect(res.status).toBe(201);
  });

  it("本文も画像もなければ 400", async () => {
    const { cookie } = await signUp();
    expect((await postForm(cookie, { body: "" })).status).toBe(400);
  });

  it("3枚以上は 400", async () => {
    const { cookie } = await signUp();
    const img = { bytes: fakeImage.webp() };
    expect((await postForm(cookie, { body: "x", images: [img, img, img] })).status).toBe(400);
  });

  it("1MB を超える画像は 400", async () => {
    const { cookie } = await signUp();
    const res = await postForm(cookie, {
      body: "x",
      images: [{ bytes: fakeImage.webp(1024 * 1024 + 1) }],
    });
    expect(res.status).toBe(400);
  });

  it("Content-Type を偽っても、中身が PNG なら 400(マジックバイトで判定)", async () => {
    const { cookie } = await signUp();
    const res = await postForm(cookie, {
      body: "x",
      images: [{ bytes: fakeImage.png(), type: "image/webp" }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "unsupported_image" });
  });

  it("dims[] の数が合わなければ 400", async () => {
    const { cookie } = await signUp();
    const form = new FormData();
    form.append("body", "x");
    form.append("images[]", new File([fakeImage.webp()], "a"));
    const res = await request("/api/posts", { method: "POST", headers: { cookie }, body: form });
    expect(res.status).toBe(400);
  });
});

describe("GET /img/*", () => {
  async function upload() {
    const { cookie } = await signUp();
    const res = await postForm(cookie, { body: "x", images: [{ bytes: fakeImage.webp(100) }] });
    const post = await res.json<Post>();
    return { cookie, post, url: post.images[0]?.url ?? "" };
  }

  it("画像を返し、長期キャッシュのヘッダーが付く", async () => {
    const { url } = await upload();
    const res = await request(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await res.arrayBuffer()).byteLength).toBe(100);
  });

  it("ETag が同じなら 304(本体を送らない)", async () => {
    const { url } = await upload();
    const first = await request(url);
    const etag = first.headers.get("etag") ?? "";
    await first.arrayBuffer();

    const second = await request(url, { headers: { "if-none-match": etag } });
    expect(second.status).toBe(304);
  });

  it("想定外の形のキーや存在しない画像は 404", async () => {
    expect((await request("/img/secret.txt")).status).toBe(404);
    expect(
      (await request("/img/posts/01ARZ3NDEKTSV4RRFFQ69G5FAV/01ARZ3NDEKTSV4RRFFQ69G5FAV.webp"))
        .status,
    ).toBe(404);
  });

  it("投稿を削除すると R2 の画像も消える", async () => {
    const { cookie, post, url } = await upload();
    const res = await request(`/api/posts/${post.id}`, { method: "DELETE", headers: { cookie } });
    expect(res.status).toBe(204);
    expect(await env.IMAGES.head(url.replace("/img/", ""))).toBeNull();
  });
});
