import { describe, expect, it } from "vitest";
import { countGraphemes } from "./text";

describe("countGraphemes", () => {
  it("日本語は1文字ずつ数える", () => {
    expect(countGraphemes("こんにちは")).toBe(5);
  });

  it("絵文字は .length と違い1文字として数える", () => {
    expect("👍".length).toBe(2);
    expect(countGraphemes("👍")).toBe(1);
  });

  it("ZWJ でつながった絵文字(家族)も1文字", () => {
    expect(countGraphemes("👨‍👩‍👧")).toBe(1);
  });
});
