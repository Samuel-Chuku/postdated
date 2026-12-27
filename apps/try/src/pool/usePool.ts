// The pool page's reads and the saver's moves: the pool and venue (polled), the cheques the pool holds,
// the saver's position and balance, deposit, withdraw, and the demo admin's venue switch.
import { useCallback, useEffect, useMemo, useState } from "react";
import { DemoAccounts, PostdatedError, type RecentCheque } from "@postdated/sdk";
import { changeVenue } from "../lib/services.ts";
import { pd } from "../lib/net.ts";
import { loadSession, saveSession, type Session } from "../lib/session.ts";
import { useVenue } from "../lib/useVenue.ts";

export interface Position {
  shares: bigint;
  value: bigint;
  totalShares: bigint;
}

/** What the saver has put in and not yet taken out, in USDC units. */
export function depositedOf(s: Session): bigint {
  if (s.saverBook) return BigInt(s.saverBook.deposited);
  if (s.withdrawn) return 0n;
  return s.cash?.deposit?.amount ? BigInt(s.cash.deposit.amount) : 0n;
}

/** Shares to burn for `amount` of a position worth `value`; all of them once the amount reaches the value. */
export function sharesFor(amount: bigint, p: Position): bigint {
  if (p.value <= 0n || amount >= p.value) return p.shares;
  const s = (amount * p.shares) / p.value;
  return s < 1n ? 1n : s > p.shares ? p.shares : s;
}

export type Move = { state: "idle" } | { state: "busy" } | { state: "done"; hash: string; amount: bigint } | { state: "failed"; name?: string; message: string };

export function usePool() {
  const [session, setSession] = useState(loadSession);
  const demo = useMemo(() => (session.secrets ? new DemoAccounts(pd, session.secrets) : undefined), [session.secrets]);
  const saver = demo?.address("saver");
  const { venue, failed, refresh: refreshVenue } = useVenue(true, 5000);

  const [terms, setTerms] = useState<{ rateBps: number; feeBps: number } | undefined>();
  useEffect(() => {
    pd.poolTerms().then(setTerms).catch(() => undefined);
  }, []);

  // The cheques the pool holds, re-read when the count changes.
  const [held, setHeld] = useState<RecentCheque[] | undefined>();
  const heldCount = venue?.held;
  useEffect(() => {
    let live = true;
    pd.cheques
      .recent({ state: "held", limit: 30 })
      .then((r) => live && setHeld(r))
      .catch(() => live && setHeld((h) => h ?? []));
    return () => {
      live = false;
    };
  }, [heldCount]);

  // The saver's position and spare USDC.
  const [position, setPosition] = useState<Position | undefined>();
  const [balance, setBalance] = useState<bigint | undefined>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!saver) return;
    let live = true;
    const read = () => {
      pd.saverPosition(saver).then((p) => live && setPosition(p)).catch(() => undefined);
      pd.usdcBalance(saver).then((b) => live && setBalance(b)).catch(() => undefined);
    };
    read();
    const timer = setInterval(read, 8000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [saver, tick]);

  const book = useCallback((f: (s: Session) => Session) => {
    setSession((s) => {
      const n = f(s);
      saveSession(n);
      return n;
    });
  }, []);

  const failure = (e: unknown): Move => ({
    state: "failed",
    name: e instanceof PostdatedError ? e.errorName : undefined,
    message: e instanceof Error ? e.message : String(e),
  });

  const [depositing, setDepositing] = useState<Move>({ state: "idle" });
  const deposit = useCallback(
    async (amount: bigint) => {
      if (!demo) return;
      setDepositing({ state: "busy" });
      try {
        const r = await pd.deposit(demo.keys.saver, amount);
        book((s) => ({
          ...s,
          saverBook: { deposited: (depositedOf(s) + amount).toString() },
          receipts: [...(s.receipts ?? []), { kind: "deposit", hash: r.hash, at: Date.now(), amount: amount.toString() }],
        }));
        setDepositing({ state: "done", hash: r.hash, amount });
        setTick((n) => n + 1);
        refreshVenue();
      } catch (e) {
        setDepositing(failure(e));
      }
    },
    [demo, book, refreshVenue],
  );

  const [withdrawing, setWithdrawing] = useState<Move>({ state: "idle" });
  const withdraw = useCallback(
    async (amount: bigint) => {
      if (!demo || !position) return;
      const shares = sharesFor(amount, position);
      setWithdrawing({ state: "busy" });
      try {
        const r = await pd.withdraw(demo.keys.saver, shares);
        book((s) => {
          const d = depositedOf(s);
          const left = shares >= position.shares ? 0n : d - (d * shares) / position.shares;
          return {
            ...s,
            saverBook: { deposited: left.toString() },
            receipts: [...(s.receipts ?? []), { kind: "withdraw", hash: r.hash, at: Date.now(), amount: r.value.toString() }],
          };
        });
        setWithdrawing({ state: "done", hash: r.hash, amount: r.value });
        setTick((n) => n + 1);
        refreshVenue();
      } catch (e) {
        setWithdrawing(failure(e));
      }
    },
    [demo, position, book, refreshVenue],
  );

  // The demo admin's switch: put the venue on ice and back, limited to one change every 30 s.
  const [switching, setSwitching] = useState(false);
  const [waitUntil, setWaitUntil] = useState<number | undefined>();
  const [offline, setOffline] = useState(false);
  const switchVenue = useCallback(
    async (to: "ice" | "active") => {
      setSwitching(true);
      const r = await changeVenue(to);
      setSwitching(false);
      if (r.ok) {
        setWaitUntil(undefined);
        setOffline(false);
        refreshVenue();
      } else if ("retryAfter" in r) setWaitUntil(Date.now() + r.retryAfter * 1000);
      else setOffline(true);
    },
    [refreshVenue],
  );

  return {
    session,
    demo,
    venue,
    failed,
    terms,
    held,
    position,
    balance,
    deposited: depositedOf(session),
    deposit,
    depositing,
    withdraw,
    withdrawing,
    switchVenue,
    switching,
    waitUntil,
    offline,
  };
}
