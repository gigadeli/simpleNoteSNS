/**
 * next build の後に実行し、out/_headers を書き出す(フェーズ7)。
 *
 * _headers は Workers Static Assets の機能で、静的ファイルを返すときに付けるヘッダーを書くファイル。
 *   /*
 *     Content-Security-Policy: ...
 *
 * CSP(Content-Security-Policy)は「このページで実行してよいスクリプトの出どころ」をブラウザに伝え、
 * XSS で紛れ込んだスクリプトを実行させない仕組み。
 *
 * 難しいところ: Next.js は HTML の中に <script>self.__next_f.push(...)</script> のような
 * インラインスクリプトを書き出す。CSP で 'unsafe-inline' を許すと XSS 対策の意味がほぼなくなる。
 * SSR なら毎回ランダムな nonce を付けられるが、static export の HTML は作り置きなので nonce が使えない。
 * そこで、ビルドされた HTML からインラインスクリプトを全部取り出し、その SHA-256 ハッシュを
 * CSP に並べる。ハッシュが一致するスクリプト(= ビルド時に Next.js が書いたもの)だけが実行される。
 */
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const OUT = new URL("../out/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

async function htmlFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((e) => {
      const path = join(dir, e.name);
      if (e.isDirectory()) return htmlFiles(path);
      return e.name.endsWith(".html") ? [path] : [];
    }),
  );
  return files.flat();
}

// src のない <script> の中身を取り出す
const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;

const hashes = new Set();
for (const file of await htmlFiles(OUT)) {
  const html = await readFile(file, "utf8");
  for (const [, body] of html.matchAll(INLINE_SCRIPT)) {
    if (!body) continue;
    hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
  }
}

const TURNSTILE = "https://challenges.cloudflare.com";

const csp = [
  "default-src 'self'",
  // 自分のサイトの JS ファイル + Next.js のインラインスクリプト(ハッシュ) + Turnstile
  `script-src 'self' ${[...hashes].sort().join(" ")} ${TURNSTILE}`,
  // React の style 属性(style={{ aspectRatio }} など)のために 'unsafe-inline' を許す。
  // CSS ではスクリプトを実行できないので、script-src ほど危険ではない
  "style-src 'self' 'unsafe-inline'",
  // blob: は投稿画面の画像プレビュー(URL.createObjectURL)
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  // Turnstile は iframe でチェックボックスを表示する
  `frame-src ${TURNSTILE}`,
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // ほかのサイトの iframe に埋め込ませない(クリックジャッキング対策)
  "frame-ancestors 'none'",
].join("; ");

const headers = `# scripts/write-headers.mjs が next build の後に生成する。手で編集しない
/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
`;
// /_next/static/* に「Cache-Control: immutable(1年)」を付けてはいけない。
// _headers は応答の状態に関係なく付くので、存在しないファイルの 404 にも付き、
// ブラウザが「このファイルは1年間ない」と覚えてしまう(デプロイ直後や古いタブで画面が壊れたままになる)。
// 何も付けなければ Workers Static Assets の既定(ETag で毎回確認し、変わっていなければ 304)になる。
// ファイル名に中身のハッシュが入っているので、304 の確認だけなら速さはほとんど変わらない。

await writeFile(join(OUT, "_headers"), headers);
console.log(`_headers: ${hashes.size} inline script hashes`);
