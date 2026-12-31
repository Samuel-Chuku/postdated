// The arithmetic and the link behind the agent page.
import { isAccountId } from "@postdated/sdk";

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
