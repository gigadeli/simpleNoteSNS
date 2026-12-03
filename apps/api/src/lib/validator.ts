/**
 * zValidator のラッパー。
 *
 * @hono/zod-validator はチェックに失敗すると 400 を返すが、既定のレスポンスは
 * Zod のエラーオブジェクトそのままで扱いにくい。ここで形をそろえる:
 *   { error: "validation_error", issues: [{ path: "body", message: "..." }] }
 *
 * 成功したときは、ハンドラで c.req.valid("json") のように「チェック済み・型付き」の値を取り出せる。
 */
import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { z } from "zod";

export function validate<Target extends keyof ValidationTargets, Schema extends z.ZodType>(
  target: Target,
  schema: Schema,
) {
  return zValidator(target, schema, (result, c) => {
    if (!result.success) {
      const issues = result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      return c.json({ error: "validation_error" as const, issues }, 400);
    }
  });
}
