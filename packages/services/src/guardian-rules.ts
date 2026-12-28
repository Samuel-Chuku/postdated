// The guardian's rules, as a pure function of what it read this loop. spec/postdated.md, "Guardian agent and keeper".
// The loop reads fresh state every time and acts at most once, so a repeat after a timeout sees the new state.

/** 7-decimal USDC units. */
export const UNIT = 10_000_000n;
/** Keep this share of the pool's value as cash. */
export const BUFFER_BPS = 2_000n;
/** Top the cash back up to the buffer when it falls below this share. */
export const LOW_CASH_BPS = 1_000n;
/** Pull everything out when utilisation stays above this for HIGH_UTIL_READS reads in a row. */
export const HIGH_UTIL = 0.95;
export const HIGH_UTIL_READS = 3;
/** Don't move less than this: fees would outweigh it. */
export const MIN_MOVE = 100n * UNIT;

export interface Reading {
  status: number;
  utilisation: number;
  cash: bigint;
  parked: bigint;
  value: bigint;
  /** The pool's own cap on the venue share, from its config. */
  maxVenueBps: bigint;
  /** Consecutive earlier reads above HIGH_UTIL. */
  highUtilReads: number;
}

export type Action =
  | { kind: "none"; reason: string }
  | { kind: "park" | "unpark"; amount: bigint; reason: string };

export const isActive = (status: number) => status <= 1;

export function statusWord(status: number): string {
  return status <= 1 ? "active" : status <= 3 ? "on ice" : status <= 5 ? "frozen" : "setup";
}

const usdc = (u: bigint) => `${u / UNIT}`;
const wholeUsdc = (u: bigint) => (u / UNIT) * UNIT;

export function decide(r: Reading): Action {
  if (!isActive(r.status)) {
    if (r.parked > 0n) return { kind: "unpark", amount: r.parked, reason: `venue status ${r.status} (${statusWord(r.status)})` };
    return { kind: "none", reason: `venue status ${r.status} (${statusWord(r.status)}); nothing parked` };
  }
  if (r.utilisation > HIGH_UTIL && r.highUtilReads + 1 >= HIGH_UTIL_READS && r.parked > 0n) {
    return { kind: "unpark", amount: r.parked, reason: `utilisation ${Math.round(r.utilisation * 100)}% for ${HIGH_UTIL_READS} reads` };
  }
  // Withdrawals shrink the pool, so what was lent within the cap can end up over it. MIN_MOVE doesn't apply: the cap comes first.
  const excess = wholeUsdc(r.parked - (r.value * r.maxVenueBps) / 10_000n);
  if (excess > 0n) return { kind: "unpark", amount: excess, reason: `over the pool's venue cap; taking back ${usdc(excess)} USDC` };
  const buffer = (r.value * BUFFER_BPS) / 10_000n;
  if (r.cash * 10_000n < r.value * LOW_CASH_BPS && r.parked > 0n) {
    const amount = r.parked < buffer - r.cash ? r.parked : buffer - r.cash;
    if (amount > 0n) return { kind: "unpark", amount, reason: `cash below ${LOW_CASH_BPS / 100n}% of the pool; topping up to ${BUFFER_BPS / 100n}%` };
  }
  if (r.utilisation > HIGH_UTIL) return { kind: "none", reason: `utilisation ${Math.round(r.utilisation * 100)}%; not parking more` };
  // Stay a hair under the pool's cap: its value is re-read inside the contract and only ever grows by accrual.
  const room = (r.value * r.maxVenueBps * 999n) / 10_000_000n - r.parked;
  const spare = r.cash - buffer;
  const amount = wholeUsdc(spare < room ? spare : room);
  if (amount >= MIN_MOVE) return { kind: "park", amount, reason: `spare cash above the ${BUFFER_BPS / 100n}% buffer (${usdc(amount)} USDC)` };
  return { kind: "none", reason: "nothing to move" };
}
