// Display helpers. Presentation only; amounts and rules come from @postdated/sdk.

/** GB7X…Q2LM */
export const short = (s: string, n = 4) => (s.length > n * 2 + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s);

/** Real seconds as "2 min 4 s" or "48 s". */
export function realDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

/** Protocol days on the demo clock, one decimal under 10. */
export function demoDays(seconds: number, daySeconds: number): string {
  const d = Math.max(0, seconds / daySeconds);
  const text = d >= 10 ? Math.floor(d).toString() : d.toFixed(1).replace(/\.0$/, "");
  return `${text} day${text === "1" ? "" : "s"}`;
}

export const utcTime = (unix: number) =>
  new Date(unix * 1000).toLocaleTimeString("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " UTC";
