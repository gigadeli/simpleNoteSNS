/**
 * GET /api/me — 自分のユーザー情報。未ログインなら 401
 */
import { Hono } from "hono";
import { toPublicUser } from "../lib/public-user";
import { requireUser } from "../middleware/session";
import type { AppEnv } from "../types";

export const meRoute = new Hono<AppEnv>().get("/", requireUser, (c) => {
  // requireUser の型のおかげで、user は null ではない(UserRow 型)
  const user = c.get("user");
  return c.json({ user: toPublicUser(user) }, 200);
});
