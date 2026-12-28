// When the keeper settles a cheque. Pure, so the limits are testable.

/** How long after the due date the keeper waits, so a visitor can press Settle first. */
export const GRACE_SECONDS = 60;
/** Cheques read and settled in one pass, at most. */
export const MAX_CHECKS = 20;
export const MAX_SENDS = 5;
/** Tries per cheque. A holder who can't receive USDC can't be paid, however often it is tried. */
export const MAX_TRIES = 6;

export interface Tracked {
  id: bigint;
  /** Unix seconds. */
  due: number;
  tries: number;
  /** Not before this (Unix seconds). */
  next: number;
}

export const track = (id: bigint, due: number): Tracked => ({ id, due, tries: 0, next: due + GRACE_SECONDS });

/** The cheques to look at now, longest overdue first. */
export function readyToSettle(list: Iterable<Tracked>, now: number): Tracked[] {
  return [...list]
    .filter((c) => c.next <= now)
    .sort((a, b) => a.due - b.due)
    .slice(0, MAX_CHECKS);
}

/** After a failed settle: when to try again (1, 2, 4… minutes on), or undefined to leave it for a person. */
export function afterFailure(c: Tracked, now: number): Tracked | undefined {
  const tries = c.tries + 1;
  return tries >= MAX_TRIES ? undefined : { ...c, tries, next: now + 60 * 2 ** (tries - 1) };
}
