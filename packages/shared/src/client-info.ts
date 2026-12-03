/**
 * ブラウザの環境情報(フェーズ7)。BAN した人の作り直しを見分けるために、書き込みのたびに送る。
 *
 * フロントは各リクエストに次のヘッダーを付ける:
 *   X-Device-Id   : localStorage に保存した、端末ごとのランダムな ID(UUID)
 *   X-Client-Info : 下の clientInfoSchema の形の JSON を encodeURIComponent したもの
 *
 * どちらも利用者が自由に書き換えられる「自己申告」なので、決め手にはしない。
 * サーバー側で分かる IP アドレスなどと組み合わせて使う。
 */
import { z } from "zod";

export const DEVICE_ID_HEADER = "X-Device-Id";
export const CLIENT_INFO_HEADER = "X-Client-Info";
export const TURNSTILE_HEADER = "X-Turnstile-Token";

/** crypto.randomUUID() の形 */
export const deviceIdSchema = z.uuid();

export const clientInfoSchema = z.object({
  /** タイムゾーン(Asia/Tokyo など) */
  tz: z.string().max(64).optional(),
  /** navigator.languages をカンマでつないだもの */
  langs: z.string().max(128).optional(),
  /** 画面の 幅x高さx色深度 */
  screen: z.string().max(32).optional(),
  /** devicePixelRatio */
  dpr: z.number().optional(),
  platform: z.string().max(64).optional(),
  /** CPU のコア数 */
  cores: z.number().int().optional(),
  /** メモリ(GB。ブラウザが丸めた値) */
  mem: z.number().optional(),
  /** タッチできる点の数 */
  touch: z.number().int().optional(),
  /** canvas に描いた結果のハッシュ(GPU・フォント・OS の違いで変わる) */
  canvas: z.string().max(64).optional(),
  /** WebGL が報告する GPU の名前 */
  gl: z.string().max(256).optional(),
});
export type ClientInfo = z.infer<typeof clientInfoSchema>;
