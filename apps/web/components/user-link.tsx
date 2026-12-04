/**
 * ユーザー名。押すとそのユーザーの詳細ページへ移る。
 * 見た目は今の名前のまま(太字)。下線は、マウスを乗せたときとフォーカスしたときだけ出す
 * (投稿のたびに下線が並ぶと、本文のリンクと見分けにくくなるため)。
 */
import Link from "next/link";
import { userHref } from "@/lib/users";

export function UserLink({ user }: { user: { id: string; name: string } }) {
  return (
    <Link
      href={userHref(user.id)}
      className="inline-block py-0.5 font-bold text-black hover:underline focus-visible:underline"
    >
      {user.name}
    </Link>
  );
}
