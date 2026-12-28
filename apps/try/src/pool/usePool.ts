// The pool page's reads and the saver's moves: the pool and venue (polled), the cheques the pool holds,
// the saver's position and balance, deposit, withdraw, and the demo admin's venue switch.
import { useCallback, useEffect, useMemo, useState } from "react";
import { DemoAccounts, PostdatedError, type RecentCheque } from "@postdated/sdk";
import { changeVenue } from "../lib/services.ts";
import { pd } from "../lib/net.ts";
import { loadSession, saveSession, type Session } from "../lib/session.ts";
import { bookWalletDeposit, useWallet, walletDeposited, walletMoved } from "../lib/wallet.ts";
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

/** Amounts are shown and typed in cents, so a position's value on screen can be up to a cent off. */
export const CENT = 100_000n;

/** Shares to burn for `amount` of a position worth `value`; all of them once less than a cent would be left. */
export function sharesFor(amount: bigint, p: Position): bigint {
  if (p.value <= 0n || amount + CENT > p.value) return p.shares;
  const s = (amount * p.shares) / p.value;
  return s < 1n ? 1n : s > p.shares ? p.shares : s;
}

export type Move = { state: "idle" } | { state: "busy" } | { state: "done"; hash: string; amount: bigint } | { state: "failed"; name?: string; message: string };

export function usePool() {
  const [session, setSession] = useState(loadSession);
  const demo = useMemo(() => (session.secrets ? new DemoAccounts(pd, session.secrets) : undefined), [session.secrets]);
  // The saver is the connected wallet, or this tab's demo saver.
  const { wallet, rev } = useWallet();
  const signer = wallet?.signer ?? demo?.keys.saver;
  const saver = signer?.publicKey();
  const [walletBook, setWalletBook] = useState<bigint | undefined>();
  useEffect(() => setWalletBook(wallet ? walletDeposited(wallet.address) : undefined), [wallet]);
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

  const [depositing, setDepositing] = useState<Move>({ state: "idle" });
  const [withdrawing, setWithdrawing] = useState<Move>({ state: "idle" });
  // The saver's position and spare USDC.
  const [position, setPosition] = useState<Position | undefined>();
  const [balance, setBalance] = useState<bigint | undefined>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setPosition(undefined);
    setBalance(undefined);
    setDepositing({ state: "idle" });
    setWithdrawing({ state: "idle" });
  }, [saver]);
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
  }, [saver, tick, rev]);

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

  const deposit = useCallback(
    async (amount: bigint) => {
      if (!signer) return;
      setDepositing({ state: "busy" });
      try {
        const r = await pd.deposit(signer, amount);
        if (wallet) {
          // Known only if this browser saw every deposit: a first one, or one on top of a known book.
          const before = position?.shares === 0n ? 0n : walletBook;
          if (before !== undefined) {
            bookWalletDeposit(wallet.address, before + amount);
            setWalletBook(before + amount);
          }
          walletMoved();
        } else book((s) => ({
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
    [signer, wallet, walletBook, position, book, refreshVenue],
  );

  const withdraw = useCallback(
    async (amount: bigint) => {
      if (!signer || !position) return;
      const shares = sharesFor(amount, position);
      setWithdrawing({ state: "busy" });
      try {
        const r = await pd.withdraw(signer, shares);
        const leftOf = (d: bigint) => (shares >= position.shares ? 0n : d - (d * shares) / position.shares);
        if (wallet) {
          if (walletBook !== undefined) {
            bookWalletDeposit(wallet.address, leftOf(walletBook));
            setWalletBook(leftOf(walletBook));
          }
          walletMoved();
        } else book((s) => {
          const left = leftOf(depositedOf(s));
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
    [signer, wallet, walletBook, position, book, refreshVenue],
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
    saver,
    wallet,
    venue,
    failed,
    terms,
    held,
    position,
    balance,
    /** Undefined for a wallet whose deposits this browser hasn't seen. */
    deposited: wallet ? walletBook : depositedOf(session),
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
