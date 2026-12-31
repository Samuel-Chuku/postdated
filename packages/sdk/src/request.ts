// A payment request, carried whole in its link: /write#to=G…&amount=250&days=30&memo=Invoice+12
// It sits after the "#", so the browser never sends it to a server. Nothing is on chain until the payer writes the cheque.
import { isAccountId } from "./address.ts";
import { usdc } from "./amount.ts";

export const DAYS = [7, 14, 30, 60, 90];
export const MEMO_MAX = 64;
export const MIN_UNITS = 10_000_000n;

export interface PaymentRequest {
  to: string;
  /** USDC units (7 decimals). */
  units: bigint;
  days: number;
  memo: string;
}

/** Control characters and text-direction marks could make a memo read as something else. */
export const cleanMemo = (s: string) => [...s.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, "")].slice(0, MEMO_MAX).join("");

/** 2500000000n → "250", 15000000n → "1.5": the same in every language. */
function plain(units: bigint): string {
  const frac = (units % MIN_UNITS).toString().padStart(7, "0").replace(/0+$/, "");
  return `${units / MIN_UNITS}${frac && `.${frac}`}`;
}

export function requestLink(origin: string, r: PaymentRequest): string {
  const q = new URLSearchParams({ to: r.to, amount: plain(r.units), days: String(r.days) });
  const memo = cleanMemo(r.memo).trim();
  if (memo) q.set("memo", memo);
  return `${origin}/write#${q}`;
}

/** The request in a link's hash: undefined when there is none, "broken" when it can't be paid as it stands. */
export function readRequest(hash: string): PaymentRequest | "broken" | undefined {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  if (!q.has("to") && !q.has("amount")) return undefined;
  const to = q.get("to") ?? "";
  const amount = q.get("amount") ?? "";
  const days = Number(q.get("days"));
  if (!isAccountId(to) || !/^\d{1,9}(\.\d{1,7})?$/.test(amount) || !DAYS.includes(days)) return "broken";
  const units = usdc(amount);
  if (units < MIN_UNITS) return "broken";
  return { to, units, days, memo: cleanMemo(q.get("memo") ?? "") };
}
