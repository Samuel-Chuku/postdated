// The house bot's rules, pure so they can be tested without a network.

/** One round every 10 minutes: with DAY_SECONDS 4 a 180-day cheque lasts 12, so one is always running. */
export const ROUND_SECONDS = 600;
/** Two days under the contract's longest term (max_term_days 180, 720 s): dueIn adds 5 s of ledger slack. 712 s, longer than a round. */
export const TERM_DAYS = 178;
export const UNIT = 10_000_000n;
/** Each house cheque: small, so the house's USDC lasts. */
export const CHEQUE_AMOUNT = 100n * UNIT;
/** Swap payer and holder when the payer has less than this. */
export const LOW_BALANCE = 1_000n * UNIT;

/** The round a moment belongs to: the idempotency key. A second pass in the same round writes nothing. */
export const roundOf = (unixSeconds: number) => Math.floor(unixSeconds / ROUND_SECONDS);

/**
 * Which house account pays this round. The first pays until it runs low, then whichever has more,
 * so the USDC circulates between the two instead of draining one.
 */
export function payerIndex(balances: [bigint, bigint]): 0 | 1 {
  if (balances[0] >= LOW_BALANCE) return 0;
  return balances[1] > balances[0] ? 1 : 0;
}

/** House cheques that are due and still open: settle them so the money comes back. Bounded. */
export function dueToSettle<T extends { id: bigint; due: bigint; open: boolean; houseHeld: boolean }>(list: T[], now: number, max = 5): T[] {
  return list.filter((c) => c.open && c.houseHeld && Number(c.due) <= now).slice(0, max);
}
