/**
 * ブラウザ側のセッション処理。
 *
 *   1. GET /api/me でログイン済みか確かめる
 *   2. 401 なら POST /api/session でユーザーを作ってもらう(Cookie はサーバーが Set-Cookie で発行)
 *
 * Cookie は HttpOnly なので、JavaScript からは読めないし、読む必要もない。
 * ブラウザが /api へのリクエストに自動で付けてくれる。
 *
 * localStorage には「表示用の名前」だけをキャッシュする。
 * 次に開いたとき、API の応答を待たずにヘッダーに名前を出せる。認証には使わない。
 */
import { type PublicUser, TURNSTILE_HEADER } from "@app/shared";
import { api } from "./api";
import { getTurnstileToken } from "./turnstile";

const CACHE_KEY = "simplenote:user";

/**
 * 実行中の処理を覚えておく変数(モジュールスコープ = ページ全体で1つ)。
 *
 * React の StrictMode(開発時)は、副作用が正しく片付けられるかを確かめるために
 * useEffect をわざと2回実行する。対策しないと POST /api/session が同時に2回飛び、
 * ユーザーが2人作られてしまう。最初の Promise を使い回すことで1回にまとめる。
 */
let pending: Promise<PublicUser> | null = null;

export function ensureSession(): Promise<PublicUser> {
  pending ??= (async () => {
    const me = await api.api.me.$get();
    if (me.ok) {
      const { user } = await me.json();
      return user;
    }
    // 注意: Hono RPC はハンドラの c.json() から型を作るので、
    // ミドルウェア(requireUser)が返す 401 はレスポンスの型に含まれない。
    // そのまま me.status === 401 と書くと「200 と 401 は重ならない」と型エラーになるので、
    // いったん number として受ける。
    const status: number = me.status;
    if (status !== 401) throw new Error(`GET /api/me failed: HTTP ${status}`);

    // ユーザーを作るときだけ Turnstile を通す(ボットによる大量作成を防ぐ。フェーズ7)
    const token = await getTurnstileToken("signup");
    const created = await api.api.session.$post(undefined, {
      headers: { [TURNSTILE_HEADER]: token },
    });
    if (!created.ok) throw new Error(`POST /api/session failed: HTTP ${created.status}`);
    const { user } = await created.json();
    return user;
  })()
    .then((user) => {
      localStorage.setItem(CACHE_KEY, JSON.stringify(user));
      return user;
    })
    .catch((err: unknown) => {
      pending = null; // 失敗したら次の呼び出しで再挑戦できるようにする
      throw err;
    });
  return pending;
}

/** localStorage にキャッシュした名前(なければ null)。表示用 */
export function readCachedUser(): PublicUser | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as PublicUser) : null;
  } catch {
    return null;
  }
}
