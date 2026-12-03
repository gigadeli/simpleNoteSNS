"use client";
/**
 * 「3分前」のような相対時刻。Intl.RelativeTimeFormat はブラウザ標準の API。
 * title 属性に正確な日時を入れ、マウスを乗せると見られるようにする。
 */
const rtf = new Intl.RelativeTimeFormat("ja", { numeric: "auto" });

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60],
  ["month", 30 * 24 * 60 * 60],
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
];

export function formatRelative(ms: number, now = Date.now()): string {
  const diffSec = Math.round((ms - now) / 1000);
  for (const [unit, sec] of UNITS) {
    if (Math.abs(diffSec) >= sec) return rtf.format(Math.round(diffSec / sec), unit);
  }
  return "たった今";
}

export function RelativeTime({ ms }: { ms: number }) {
  const date = new Date(ms);
  return (
    <time dateTime={date.toISOString()} title={date.toLocaleString("ja-JP")}>
      {formatRelative(ms)}
    </time>
  );
}
