/**
 * 画像の種類と実寸の読み取り(lib/image.ts の inspectImage)。
 * ブラウザが書き出す形(非可逆 WebP = VP8、可逆 WebP = VP8L、透過やメタデータ付き = VP8X、
 * JPEG のベースライン・プログレッシブ)を、ヘッダーだけ本物の形にしたバイト列で確かめる。
 * 本物のファイルでの確認は、sharp で書き出した画像で手元で行った(2026-12-05)。
 */
import { describe, expect, it } from "vitest";
import { inspectImage } from "../src/lib/image";
import { fakeImage } from "./helpers";

function webp(chunk: string, bytes: [number, number[]]): Uint8Array {
  const b = new Uint8Array(40);
  b.set(new TextEncoder().encode(`RIFF....WEBP${chunk}`), 0);
  b.set(bytes[1], bytes[0]);
  return b;
}

describe("inspectImage", () => {
  it("WebP の3つの形式から幅・高さを読む", () => {
    // VP8: 23バイト目に 9D 01 2A、続けて幅・高さ(各14bit、リトルエンディアン)
    const vp8 = webp("VP8 ", [23, [0x9d, 0x01, 0x2a, 0xd2, 0x04, 0x37, 0x02]]);
    expect(inspectImage(vp8)).toMatchObject({ ext: "webp", width: 1234, height: 567 });

    // VP8L: 20バイト目が 0x2F、続く32bit に「幅-1」「高さ-1」を14bit ずつ
    const bits = (1234 - 1) | ((567 - 1) << 14);
    const vp8l = webp("VP8L", [
      20,
      [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff],
    ]);
    expect(inspectImage(vp8l)).toMatchObject({ ext: "webp", width: 1234, height: 567 });

    expect(inspectImage(fakeImage.webp(64, 1234, 567))).toMatchObject({ width: 1234, height: 567 });
  });

  it("JPEG は途中のセグメントを読み飛ばして SOF の幅・高さを読む(プログレッシブ = SOF2 も)", () => {
    expect(inspectImage(fakeImage.jpeg(64, 1234, 567))).toMatchObject({
      contentType: "image/jpeg",
      width: 1234,
      height: 567,
    });

    const progressive = fakeImage.jpeg(64, 30, 20);
    progressive[9] = 0xc2;
    expect(inspectImage(progressive)).toMatchObject({ width: 30, height: 20 });

    // SOF の前にハフマン表(C4)があっても、それを大きさと読み違えない
    const b = new Uint8Array(64);
    b.set([0xff, 0xd8, 0xff, 0xc4, 0x00, 0x04, 0x99, 0x99], 0);
    b.set([0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x14, 0x00, 0x1e], 8);
    expect(inspectImage(b)).toMatchObject({ width: 30, height: 20 });
  });

  it("アニメーション WebP(VP8X の 0x02 の印)は null", () => {
    const animated = fakeImage.webp(64, 100, 100);
    animated[20] = 0x02;
    expect(inspectImage(animated)).toBeNull();
    // 透過(0x10)だけなら受け付ける
    const alpha = fakeImage.webp(64, 100, 100);
    alpha[20] = 0x10;
    expect(inspectImage(alpha)).toMatchObject({ width: 100, height: 100 });
  });

  it("壊れたデータや知らない形式は null", () => {
    expect(inspectImage(new Uint8Array(4))).toBeNull();
    expect(inspectImage(webp("XXXX", [0, []]))).toBeNull();
    // JPEG だが SOF が見つからないまま終わる
    expect(
      inspectImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0, 0, 0, 0, 0, 0])),
    ).toBeNull();
    // セグメントの長さが壊れている(2未満)
    expect(
      inspectImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00, 0, 0, 0, 0, 0, 0])),
    ).toBeNull();
  });
});
