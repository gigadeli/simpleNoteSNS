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

  // ウィジェットを置く場所。チェックボックスが必要になったときだけ見える(画面の下中央)。
  // z-50 にして、投稿中のローディング表示(z-40)より上に出す
  const container = document.createElement("div");
  container.className = "fixed bottom-4 left-1/2 z-50 -translate-x-1/2";
  container.dataset.turnstile = ""; // ローディング表示が inert を付けないための目印
  // モーダルの <dialog> が開いているときは、その中に置く。外に置くと、ダイアログの下に隠れ、
  // ブラウザがダイアログの外に付ける inert で押せなくなる
  (document.querySelector("dialog[open]") ?? document.body).appendChild(container);

  let widgetId: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      widgetId = turnstile.render(container, {
        sitekey: SITE_KEY,
        action,
        appearance: "interaction-only",
        callback: resolve,
        "error-callback": (code) => reject(new Error(`turnstile error: ${code}`)),
        "expired-callback": () => reject(new Error("turnstile expired")),
      });
    });
  } finally {
    if (widgetId) turnstile.remove(widgetId);
    container.remove();
  }
}
