/**
 * 端末 ID とブラウザ環境の情報を作る(フェーズ7)。
 *
 * サーバーはこれを IP アドレスと合わせて記録し、BAN した人が Cookie を消して
 * 別のアカウントを作り直したときに見分ける手がかりにする(apps/api/src/lib/trace.ts)。
 *
 * - 端末 ID: localStorage に保存したランダムな UUID。Cookie だけを消した場合は残る
 * - 環境情報: 画面サイズ・タイムゾーン・CPU コア数・GPU の名前・canvas の描画結果など。
 *   1つ1つはありふれた値でも、組み合わせると端末ごとにかなり違う値になる(ブラウザ指紋)
 *
 * どちらも利用者が書き換えられる「自己申告」。サーバー側でも決め手にはしていない。
 */
import type { ClientInfo } from "@app/shared";

const DEVICE_KEY = "simplenote:device";

/** 端末 ID(なければ作って保存する) */
export function getDeviceId(): string | null {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return null; // localStorage が使えない(プライベートモードの一部など)
  }
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * canvas に文字と図形を描き、その画素のハッシュを取る。
 * 同じ命令でも、OS・GPU・フォント・アンチエイリアスの違いで、画素がわずかに変わる。
 */
async function canvasHash(): Promise<string | undefined> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.textBaseline = "top";
    ctx.font = "16px sans-serif";
    ctx.fillStyle = "#f60";
    ctx.fillRect(100, 1, 62, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("simpleNote 短文 🐾", 2, 15);
    ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
    ctx.beginPath();
    ctx.arc(200, 30, 20, 0, Math.PI * 2);
    ctx.fill();
    return (await sha256(canvas.toDataURL())).slice(0, 32);
  } catch {
    return undefined;
  }
}

/** WebGL が報告する GPU の名前(例: ANGLE (NVIDIA GeForce RTX 3060 ...)) */
function webglRenderer(): string | undefined {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return undefined;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    return typeof name === "string" ? name.slice(0, 256) : undefined;
  } catch {
    return undefined;
  }
}

/** navigator のうち、標準の型定義にない項目 */
type NavigatorExtras = Navigator & {
  deviceMemory?: number;
  userAgentData?: { platform?: string };
};

async function collect(): Promise<ClientInfo> {
  const nav = navigator as NavigatorExtras;
  return {
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    langs: nav.languages.join(",").slice(0, 128),
    screen: `${screen.width}x${screen.height}x${screen.colorDepth}`,
    dpr: window.devicePixelRatio,
    platform: (nav.userAgentData?.platform ?? nav.platform).slice(0, 64),
    cores: nav.hardwareConcurrency,
    mem: nav.deviceMemory,
    touch: nav.maxTouchPoints,
    canvas: await canvasHash(),
    gl: webglRenderer(),
  };
}

/** 1ページにつき1回だけ集める(Promise を使い回す) */
let cached: Promise<string> | null = null;

/** X-Client-Info ヘッダーの値(JSON を encodeURIComponent したもの。ヘッダーは ASCII のみのため) */
export function clientInfoHeader(): Promise<string> {
  cached ??= collect()
    .then((info) => encodeURIComponent(JSON.stringify(info)))
    .catch(() => "");
  return cached;
}
