/**
 * ID の発行。ULID(Universally Unique Lexicographically Sortable Identifier)を使う。
 *
 *   01JF3Z8K5Q   2M7X9C4T6V8B0N1PQR
 *   └ 時刻(48bit)└ ランダム(80bit)
 *
 * - 先頭が時刻なので、文字列として並べ替えると作成順になる
 *   → 「id の降順 = 新しい順」として、タイムラインのカーソルにそのまま使える
 * - UUID v4 は完全ランダムなので、この性質がない
 *
 * monotonicFactory: 同じミリ秒に複数作っても、必ず前より大きい値になる
 */
import { monotonicFactory } from "ulid";

export const newId = monotonicFactory();
