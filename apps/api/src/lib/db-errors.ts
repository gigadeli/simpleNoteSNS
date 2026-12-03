/**
 * D1(SQLite)の UNIQUE 制約違反かどうかを判定する。
 *
 * D1 のエラーメッセージ例:
 *   "D1_ERROR: UNIQUE constraint failed: users.name: SQLITE_CONSTRAINT"
 * Drizzle は元のエラーを DrizzleQueryError で包み、`cause` に入れることがあるので、
 * cause もたどって調べる。
 */
export function isUniqueViolation(err: unknown, column: string): boolean {
  let e: unknown = err;
  while (e instanceof Error) {
    if (e.message.includes(`UNIQUE constraint failed: ${column}`)) return true;
    e = e.cause;
  }
  return false;
}
