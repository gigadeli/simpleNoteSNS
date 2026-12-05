/**
 * 利用者の痕跡(IP アドレス・端末・ブラウザ環境)を集めて保存する(フェーズ7)。
 *
 * 目的: BAN した人が Cookie を消して別のアカウントを作り直したとき、
 *       「前と同じ人かもしれない」と見分けられるようにする。
 *
 * 集める情報と、その確からしさ:
 *
 *   | 情報        | 取り方                          | 偽装のしやすさ | 別人と重なる可能性 |
 *   |-------------|---------------------------------|----------------|--------------------|
 *   | 端末 ID     | localStorage のランダムな UUID  | 消せば変わる   | ほぼない           |
 *   | IP          | CF-Connecting-IP ヘッダー       | VPN で変わる   | 携帯回線は多い     |
 *   | IP の範囲   | IPv4 /24・IPv6 /48              | VPN で変わる   | 多い               |
 *   | 指紋(fp)    | 画面・GPU・タイムゾーンなど     | 変えにくい     | 同じ機種だと多い   |
 *
 * どれも決め手にはならないので、強さに応じて「自動で BAN」と「要確認の印」を使い分ける
 * (applyBanSignals)。
 *
 * IP アドレスは HMAC でハッシュ化して保存する。理由は ipHmac のコメントを参照。
 */
import {
  CLIENT_INFO_HEADER,
  type ClientInfo,
  clientInfoSchema,
  DEVICE_ID_HEADER,
  deviceIdSchema,
} from "@app/shared";
import type { Context } from "hono";

export type Trace = {
  traceKey: string;
  ipHash: string;
  ipNetHash: string;
  ipMasked: string;
  country: string | null;
  asn: number | null;
  asOrg: string | null;
  userAgent: string;
  acceptLanguage: string | null;
  deviceId: string | null;
  fpHash: string | null;
  client: ClientInfo | null;
};

const encoder = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/**
 * HMAC の鍵のキャッシュ。importKey は毎回やると無駄なので、Worker のグローバル変数に置く。
 * (秘密鍵から作った値で、誰のリクエストでも同じなので、グローバルに置いてよい)
 */
let hmacKey: { secret: string; key: CryptoKey } | null = null;

/**
 * IP アドレスを HMAC-SHA256 でハッシュ化する。
 *
 * ただの SHA-256 では足りない理由:
 *   IPv4 アドレスは約43億通りしかない。全部のハッシュを計算しても、今の PC なら数分で終わる。
 *   つまり DB が漏れたら、ハッシュから元の IP を逆算できてしまう。
 *   HMAC は「秘密鍵」を混ぜてハッシュ化するので、鍵を知らなければ総当たりできない。
 *   鍵は DB とは別の場所(Workers の Secret)に置く。
 */
export async function ipHmac(secret: string, value: string): Promise<string> {
  if (hmacKey?.secret !== secret) {
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    hmacKey = { secret, key };
  }
  return toHex(await crypto.subtle.sign("HMAC", hmacKey.key, encoder.encode(value)));
}

/** IPv6 の省略形(2001:db8::1)を、8つのブロックに展開する */
function expandIPv6(ip: string): string[] | null {
  const [head = "", tail, ...rest] = ip.split("::");
  if (rest.length > 0) return null;
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? missing !== 0 : missing < 1) return null;
  return [...left, ...Array<string>(tail === undefined ? 0 : missing).fill("0"), ...right].map(
    (b) => b.toLowerCase().padStart(4, "0"),
  );
}

/**
 * IP アドレスの書き方をそろえる(RFC 5952 の形: 小文字、各ブロックの先頭の 0 を省く、
 * いちばん長い「0 のブロックの並び(2つ以上)」を :: にする)。
 *
 * IPv6 は同じアドレスでも「2001:DB8::1」「2001:0db8:0:0:0:0:0:1」のように何通りも書ける。
 * ハッシュ化してから比べるので、書き方がずれると同じアドレスでも一致しない。
 * Cloudflare が渡す CF-Connecting-IP はこの形なので、管理画面で入力された IP もこの形にしてから比べる。
 * IPv4 と、形が読めないものはそのまま返す。
 */
export function canonicalIp(ip: string): string {
  if (!ip.includes(":")) return ip;
  const blocks = expandIPv6(ip);
  if (!blocks) return ip.toLowerCase();
  const short = blocks.map((b) => b.replace(/^0+(?=.)/, ""));
  // いちばん長い 0 の並び(同じ長さなら先のもの)を探す
  let best = { start: -1, len: 0 };
  for (let i = 0; i < 8; ) {
    if (short[i] !== "0") {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && short[j] === "0") j++;
    if (j - i > best.len) best = { start: i, len: j - i };
    i = j;
  }
  if (best.len < 2) return short.join(":");
  const head = short.slice(0, best.start).join(":");
  const tail = short.slice(best.start + best.len).join(":");
  return `${head}::${tail}`;
}

/**
 * レート制限で「同じ接続元」とみなす単位。
 *   IPv4: アドレスそのもの
 *   IPv6: 先頭 64bit(/64)。1つの回線や VPS には /64 がまとめて割り当てられるのがふつうで、
 *         アドレス単位で数えると、末尾を変えるだけでいくらでも別の接続元になれてしまう
 */
export function rateLimitIpKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const blocks = expandIPv6(ip);
  return blocks ? `${blocks.slice(0, 4).join(":")}::/64` : ip.toLowerCase();
}

/**
 * IP アドレスの「ネットワーク部分」と、表示用に伏せた形を作る。
 *   IPv4: 203.0.113.45      → 範囲 203.0.113.0/24        表示 203.0.113.*
 *   IPv6: 2001:db8:1:2::abc → 範囲 2001:0db8:0001::/48   表示 2001:0db8:0001:*
 * IPv6 は1つの家庭に /48〜/64 がまとめて割り当てられることが多く、末尾は端末ごとに変わる。
 */
export function ipNetwork(ip: string): { net: string; masked: string } {
  if (ip.includes(":")) {
    const blocks = expandIPv6(ip);
    if (!blocks) return { net: ip, masked: "?" };
    const prefix = blocks.slice(0, 3).join(":");
    return { net: `${prefix}::/48`, masked: `${prefix}:*` };
  }
  const octets = ip.split(".");
  if (octets.length !== 4) return { net: ip, masked: "?" };
  const prefix = octets.slice(0, 3).join(".");
  return { net: `${prefix}.0/24`, masked: `${prefix}.*` };
}

/** X-Client-Info ヘッダーを読む。壊れていたら null(エラーにはしない) */
export function parseClientInfo(header: string | undefined): ClientInfo | null {
  if (!header || header.length > 2048) return null;
  try {
    const parsed = clientInfoSchema.safeParse(JSON.parse(decodeURIComponent(header)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * ブラウザ環境の指紋(fingerprint)。
 * 端末 ID と違って、localStorage を消しても変わらない。
 * ただし同じ機種・同じブラウザ・同じ設定の人(特に iPhone)は同じ値になりやすい。
 */
export async function fingerprint(
  client: ClientInfo,
  userAgent: string,
  acceptLanguage: string | null,
): Promise<string> {
  // キーの順番を固定して文字列にする(順番が変わると別のハッシュになるため)
  const parts = [
    userAgent,
    acceptLanguage ?? "",
    client.tz,
    client.langs,
    client.screen,
    client.dpr,
    client.platform,
    client.cores,
    client.mem,
    client.touch,
    client.canvas,
    client.gl,
  ];
  return sha256Hex(JSON.stringify(parts));
}

/** リクエストから痕跡を集める */
export async function collectTrace(c: Context, secret: string): Promise<Trace> {
  // Cloudflare は接続元の IP を CF-Connecting-IP ヘッダーに入れて Worker に渡す。
  // (X-Forwarded-For は利用者が自由に付けられるので信用しない)
  const ip = canonicalIp(c.req.header("cf-connecting-ip") ?? "0.0.0.0");
  const { net, masked } = ipNetwork(ip);

  // request.cf: Cloudflare が付ける接続元の情報(国・ネットワーク事業者など)
  const cf = (c.req.raw as { cf?: IncomingRequestCfProperties }).cf;

  const userAgent = (c.req.header("user-agent") ?? "").slice(0, 512);
  const acceptLanguage = c.req.header("accept-language")?.slice(0, 128) ?? null;

  const rawDevice = c.req.header(DEVICE_ID_HEADER);
  const deviceId = deviceIdSchema.safeParse(rawDevice).success ? (rawDevice as string) : null;

  const client = parseClientInfo(c.req.header(CLIENT_INFO_HEADER));
  const fpHash = client ? await fingerprint(client, userAgent, acceptLanguage) : null;

  const [ipHash, ipNetHash] = await Promise.all([ipHmac(secret, ip), ipHmac(secret, net)]);
  const traceKey = await sha256Hex([ipHash, deviceId, fpHash, userAgent].join("|"));

  return {
    traceKey,
    ipHash,
    ipNetHash,
    ipMasked: masked,
    country: typeof cf?.country === "string" ? cf.country : null,
    asn: typeof cf?.asn === "number" ? cf.asn : null,
    asOrg: typeof cf?.asOrganization === "string" ? cf.asOrganization : null,
    userAgent,
    acceptLanguage,
    deviceId,
    fpHash,
    client,
  };
}
