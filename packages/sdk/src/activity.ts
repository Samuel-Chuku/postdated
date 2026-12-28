// What has just happened in the pool, worked out from its own chain events.

export type PoolActivityKind = "deposit" | "withdraw" | "cash" | "settle" | "lend" | "return";

export interface PoolActivity {
  kind: PoolActivityKind;
  /** USDC units: in or out for a saver, paid to the holder for a cheque cashed early, the face for one that settled. */
  amount: bigint;
  /** The cheque, for "cash" and "settle". */
  cheque?: bigint;
  /** For "return": the guardian did it, not a passer-by. */
  byGuardian?: boolean;
  tx: string;
  ledger: number;
  /** Unix seconds of the ledger. */
  at: number;
}

/** The pool events that move money, and the field that holds the amount. */
export const POOL_EVENTS: Record<string, { kind: PoolActivityKind; amount: string; topics: number }> = {
  deposited: { kind: "deposit", amount: "amount", topics: 2 },
  withdrawn: { kind: "withdraw", amount: "amount", topics: 2 },
  cashed: { kind: "cash", amount: "price", topics: 2 },
  settled: { kind: "settle", amount: "face", topics: 2 },
  parked: { kind: "lend", amount: "amount", topics: 1 },
  unparked: { kind: "return", amount: "amount", topics: 1 },
};

/** One decoded pool event as an activity; undefined for an event that moves no money. */
export function poolActivity(topics: unknown[], value: unknown, at: { tx: string; ledger: number; at: number }): PoolActivity | undefined {
  const event = POOL_EVENTS[String(topics[0])];
  if (!event) return undefined;
  const v = (value ?? {}) as Record<string, unknown>;
  return {
    kind: event.kind,
    amount: BigInt((v[event.amount] ?? 0) as bigint),
    ...(event.kind === "cash" || event.kind === "settle" ? { cheque: BigInt(topics[1] as bigint) } : {}),
    ...(event.kind === "return" ? { byGuardian: !!v.by_guardian } : {}),
    ...at,
  };
}
