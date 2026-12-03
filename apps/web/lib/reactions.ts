/**
 * リアクションの付け外し(楽観的更新)。
 *
 * ボタンを押した瞬間に画面の数を変え(onMutate)、サーバーの返事が来たら
 * サーバーの値で上書きする(onSuccess)。失敗したら押す前に戻す(onError)。
 * 「押したのに反応が遅い」と感じさせないための定番の手法。
 */
import type { Reaction } from "@app/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { parseResponse } from "./fetcher";
import { findPostInTimeline, type Post, updatePostInTimeline } from "./posts";

type Input = { emoji: Reaction; on: boolean }; // on = true なら付ける、false なら外す

function applyLocally(post: Post, { emoji, on }: Input): Post {
  const counts = { ...post.reactionCounts };
  const already = post.myReactions.includes(emoji);
  if (on && !already) counts[emoji] = (counts[emoji] ?? 0) + 1;
  if (!on && already) {
    const next = (counts[emoji] ?? 1) - 1;
    if (next > 0) counts[emoji] = next;
    else delete counts[emoji];
  }
  const mine = on
    ? [...new Set([...post.myReactions, emoji])]
    : post.myReactions.filter((e) => e !== emoji);
  return { ...post, reactionCounts: counts, myReactions: mine };
}

export function useToggleReaction(post: Post) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ emoji, on }: Input) => {
      const route = api.api.posts[":id"].reactions[":emoji"];
      const args = { param: { id: post.id, emoji } };
      return parseResponse(on ? route.$put(args) : route.$delete(args));
    },
    onMutate: (input) => {
      // props の post ではなくキャッシュの最新の状態を保存する
      // (素早く連打したとき、まだ画面に反映されていない直前の変更を巻き戻さないように)
      const before = findPostInTimeline(queryClient, post.id) ?? post;
      updatePostInTimeline(queryClient, post.id, (p) => applyLocally(p, input));
      return { before };
    },
    onError: (_err, _input, context) => {
      if (context) updatePostInTimeline(queryClient, post.id, () => context.before);
    },
    onSuccess: (state) => {
      // サーバーの値が正。ほかの人が同時に押した分もここで反映される
      updatePostInTimeline(queryClient, post.id, (p) => ({ ...p, ...state }));
    },
  });
}
