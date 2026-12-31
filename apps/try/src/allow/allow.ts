// The arithmetic and the link behind the agent page.
import { isAccountId, type AllowanceEvent } from "@postdated/sdk";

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

export type Told = AllowanceEvent & { changed?: boolean };
/** A change of limits is a close and an open a moment later. */
const CHANGE_S = 600;

/** One agent's events as its owner knows them, newest first: a change of limits is one line, not a stop and a start. */
export function tell(events: AllowanceEvent[]): Told[] {
  const out: Told[] = [];
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const before = out[out.length - 1];
    if (e.kind === "opened" && before?.kind === "closed" && e.at - before.at <= CHANGE_S) {
      out.pop();
      out.push({ ...e, changed: true });
    } else out.push(e);
  }
  return out.reverse();
}
