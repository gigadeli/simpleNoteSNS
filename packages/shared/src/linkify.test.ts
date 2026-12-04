import { describe, expect, it } from "vitest";
import { splitLinks } from "./linkify";

const urls = (text: string) =>
  splitLinks(text)
    .filter((p) => p.type === "url")
    .map((p) => p.value);

describe("splitLinks", () => {
  it("URL のない本文は1つの文字のまま", () => {
    expect(splitLinks("こんにちは")).toEqual([{ type: "text", value: "こんにちは" }]);
    expect(splitLinks("")).toEqual([]);
  });

  it("文中の URL を切り出し、前後の文字はそのまま残す", () => {
    expect(splitLinks("見て https://example.com/a?b=1#c ね")).toEqual([
      { type: "text", value: "見て " },
      { type: "url", value: "https://example.com/a?b=1#c" },
      { type: "text", value: " ね" },
    ]);
  });

  it("日本語の文字が来たら URL はそこで終わる", () => {
    expect(urls("https://example.com/を見て")).toEqual(["https://example.com/"]);
    expect(urls("(https://example.com)")).toEqual(["https://example.com"]);
    expect(urls("「https://example.com」")).toEqual(["https://example.com"]);
  });

  it("末尾の句読点と、対になっていない閉じかっこは外す", () => {
    expect(urls("https://example.com.")).toEqual(["https://example.com"]);
    expect(urls("https://example.com/?q=1!")).toEqual(["https://example.com/?q=1"]);
    expect(urls("(https://example.com/a)")).toEqual(["https://example.com/a"]);
  });

  it("URL の中で対になっているかっこは残す", () => {
    expect(urls("https://ja.wikipedia.org/wiki/Foo_(bar)")).toEqual([
      "https://ja.wikipedia.org/wiki/Foo_(bar)",
    ]);
  });

  it("複数の URL と改行", () => {
    expect(urls("a http://a.example\nb https://b.example/x")).toEqual([
      "http://a.example",
      "https://b.example/x",
    ]);
  });

  it("http(s) 以外や、ホストのないものはリンクにしない", () => {
    expect(urls("javascript:alert(1)")).toEqual([]);
    expect(urls("ftp://example.com")).toEqual([]);
    expect(urls("https://")).toEqual([]);
    expect(urls("https://...")).toEqual([]);
  });

  it("HTML のような文字は URL に含めない", () => {
    expect(urls('https://example.com/"><script>')).toEqual(["https://example.com/"]);
  });
});
