// static export 時に out/404.html として書き出される(wrangler.jsonc の not_found_handling で使う)
export default function NotFound() {
  return (
    <main className="mx-auto max-w-xl p-6">
      <h1 className="text-xl font-bold">ページが見つかりません</h1>
    </main>
  );
}
