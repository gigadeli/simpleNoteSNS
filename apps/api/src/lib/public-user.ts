import type { PublicUser } from "@app/shared";
import type { UserRow } from "../types";

/** DB の行を、画面に出してよい形に変換する(status などの内部情報を落とす) */
export function toPublicUser(user: UserRow): PublicUser {
  return { id: user.id, name: user.name, createdAt: user.createdAt.getTime() };
}
