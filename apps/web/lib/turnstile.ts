/**
 * Cloudflare Turnstile のトークンを取る(フェーズ7)。
 *
 *   const token = await getTurnstileToken("post");
 *   → API に X-Turnstile-Token ヘッダーで送る。サーバーが siteverify で本物か確かめる
 *
 * - スクリプト(api.js)は、初めて必要になったときに読み込む。タイムラインを見るだけの人には読み込まない
 * - appearance: "interaction-only" … ほとんどの人には何も表示されない。
 *   怪しいと判断されたときだけ、チェックボックスが画面に出る
 * - トークンは1回しか使えず、5分で切れる。そのため操作のたびにウィジェットを作り、使い終わったら消す
 * - サイトキーは公開してよい値(HTML に埋め込まれる)。秘密なのはサーバー側のシークレットキー
 */

/** ビルド時に埋め込まれる。未設定なら Cloudflare 公式のテスト用キー(必ず成功する) */
const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "1x00000000000000000000AA";

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      appearance?: "always" | "execute" | "interaction-only";
      callback?: (token: string) => void;
      "error-callback"?: (code: string) => void;
      "expired-callback"?: () => void;
      "before-interactive-callback"?: () => void;
      "after-interactive-callback"?: () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

/*
 * 「チェックボックスを押してもらう必要があるか」を画面の他の部品(ヘッダーなど)に知らせる。
 * React の useSyncExternalStore で読む: useSyncExternalStore(subscribeTurnstileWaiting, isTurnstileWaiting, () => false)
 */
let waiting = 0;
const listeners = new Set<() => void>();
function setWaiting(delta: number) {
  waiting += delta;
  for (const l of listeners) l();
}
export function subscribeTurnstileWaiting(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function isTurnstileWaiting() {
  return waiting > 0;
}

function loadScript(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile not found"));
    script.onerror = () => reject(new Error("failed to load turnstile"));
    document.head.appendChild(script);
  }).catch((err: unknown) => {
    loading = null; // 次の呼び出しで読み込み直せるようにする
    throw err;
  });
  return loading;
}

/** 操作名(action)はサーバーの requireTurnstile と同じ名前にする */
export async function getTurnstileToken(action: "signup" | "post"): Promise<string> {
  const turnstile = await loadScript();

  // ウィジェットを置く場所。チェックボックスが必要になったときだけ、画面の下端に白い帯として出す。
  // 何の確認なのかを一文で添える(説明がないと、広告や怪しい表示に見えるため)。
  // z-50 にして、投稿中のローディング表示(z-40)や右下の「＋」より上に出す
  const container = document.createElement("div");
  // ウィジェット自体は表示を消さない(display:none の中に置くと確認が動かないことがあるため)。
  // 必要になるまでは中身が空で大きさもないので、透明な帯は押せないようにしておくだけでよい
  container.className =
    "pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] data-on:pointer-events-auto data-on:border-t data-on:border-neutral-200 data-on:bg-white data-on:pt-3 data-on:shadow-[0_-12px_30px_-12px_rgba(0,0,0,0.25)]";
  container.dataset.turnstile = ""; // ローディング表示が inert を付けないための目印
  const note = document.createElement("p");
  note.className = "hidden text-sm font-medium text-black";
  note.textContent =
    action === "signup"
      ? "はじめに、ロボットでないことを確認します"
      : "投稿の前に、ロボットでないことを確認します";
  const widget = document.createElement("div");
  // 万一 before-interactive-callback が来なくても、チェックボックスだけは押せるようにしておく
  widget.className = "pointer-events-auto";
  container.append(note, widget);
  // モーダルの <dialog> が開いているときは、その中に置く。外に置くと、ダイアログの下に隠れ、
  // ブラウザがダイアログの外に付ける inert で押せなくなる
  (document.querySelector("dialog[open]") ?? document.body).appendChild(container);

  let shown = false;
  const show = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    container.toggleAttribute("data-on", on);
    note.classList.toggle("hidden", !on);
    setWaiting(on ? 1 : -1);
  };

  let widgetId: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      widgetId = turnstile.render(widget, {
        sitekey: SITE_KEY,
        action,
        appearance: "interaction-only",
        callback: resolve,
        "error-callback": (code) => reject(new Error(`turnstile error: ${code}`)),
        "expired-callback": () => reject(new Error("turnstile expired")),
        "before-interactive-callback": () => show(true),
        "after-interactive-callback": () => show(false),
      });
    });
  } finally {
    if (widgetId) turnstile.remove(widgetId);
    show(false);
    container.remove();
  }
}
