// The arithmetic and the link behind the agent page.
import { isAccountId, type AllowanceEvent, type AskedPayment } from "@postdated/sdk";

/** Real seconds: an allowance guards a key, so it doesn't run on the demo clock. */
export const DAY = 86_400;
export const STEPS = [1, 7, 30, 90];

/** The agent's account from "#agent=G…". */
export function agentIn(hash: string): string | undefined {
  const a = new URLSearchParams(hash.replace(/^#/, "")).get("agent")?.trim();
  return a && isAccountId(a) ? a : undefined;
}

/** What a new allowance can hold: the wallet's own USDC, and what comes back from the one it replaces. */
export const refundable = (balance: bigint, old?: bigint) => balance + (old ?? 0n);

/** The owner kept the amount as it was, but less came back: use what came back. Any other amount stays as asked. */
export const least = (asked: bigint, back: bigint, before: bigint) => (asked === before && back < asked && back > 0n ? back : asked);

/** What the agent can still write in the current 24 hours, as the contract counts them. */
export function leftToday(a: { per_day: bigint; recent: readonly { at: bigint; amount: bigint }[] }, now: number): bigint {
  const spent = a.recent.filter((s) => Number(s.at) + DAY > now).reduce((sum, s) => sum + BigInt(s.amount), 0n);
  const left = BigInt(a.per_day) - spent;
  return left > 0n ? left : 0n;
}

/** Who gets more from one list than the owner allows in one cheque, and how much: a payment cut into pieces. */
export function overOne(payments: readonly Pick<AskedPayment, "to" | "amount">[], perCheque: bigint): [string, bigint][] {
  const sums = new Map<string, bigint>();
  for (const p of payments) sums.set(p.to, (sums.get(p.to) ?? 0n) + BigInt(p.amount));
  return [...sums].filter(([, sum]) => sum > perCheque);
}

export type Told = AllowanceEvent & { changed?: boolean; count?: number };
/** A change of limits is a close and an open a moment later. */
const CHANGE_S = 600;

/**
 * One agent's events as its owner knows them, newest first. A change of limits is one line, not a stop and a start, and
 * so are a request and its answer.
 */
export function tell(events: AllowanceEvent[]): Told[] {
  const out: Told[] = [];
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const before = out[out.length - 1];
    if (e.kind === "opened" && before?.kind === "closed" && e.at - before.at <= CHANGE_S) {
      out.pop();
      out.push({ ...e, changed: true });
    } else if (e.kind === "approved" || e.kind === "declined") {
      const i = out.findIndex((x) => x.kind === "requested" && x.allowance === e.allowance && x.request === e.request);
      const asked = i < 0 ? undefined : out.splice(i, 1)[0];
      // A no doesn't say what it was for; the request before it does.
      out.push(asked && e.kind === "declined" ? { ...e, count: asked.count, amount: asked.amount } : e);
    } else out.push(e);
  }
  return out.reverse();
}

/** Agents that have no allowance open any more, each once, by its newest one. Takes them newest first. */
export function past<A extends { agent: string; closed: boolean }>(all: readonly A[]): A[] {
  const seen = new Set(all.filter((a) => !a.closed).map((a) => a.agent));
  return all.filter((a) => !seen.has(a.agent) && !!seen.add(a.agent));
}

/** Where a tab stands. `now` is the chain's time. */
export const tabState = (x: { closed: boolean; leaves: bigint }, now: number): "open" | "closing" | "over" | "closed" =>
  x.closed ? "closed" : BigInt(x.leaves) === 0n ? "open" : Number(x.leaves) > now ? "closing" : "over";
