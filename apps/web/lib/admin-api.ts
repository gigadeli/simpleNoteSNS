/**
 * 管理者用 Worker の API クライアント(Hono RPC)。
 * 管理画面は管理者用 Worker(simple-note-sns-admin)から配信されるので、
 * 同じオリジンの /api/admin/* を呼べばよい。Access のログイン情報(Cookie)はブラウザが自動で付ける。
 */
import type { AdminAppType } from "@app/api/admin";
import { hc } from "hono/client";

export const adminApi = hc<AdminAppType>("/").api.admin;
