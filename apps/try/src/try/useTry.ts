// The try page's state and actions: three accounts, one cheque, and the steps of its life.
// Protocol rules live in @postdated/sdk; this only sequences the calls and remembers them for the tab.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CASH_STEPS,
  DemoAccounts,
  PostdatedError,
  ROLES,
  SETUP_STEPS,
  Status,
  newDemoSecrets,
  toPostdatedError,
  usdc,
  type CashEvent,
  type CashStep,
  type Quote,
  type Role,
  type SettleEvent,
  type SettleResult,
  type SetupEvent,
  type SetupStep,
  type WithdrawEvent,
} from "@postdated/sdk";
import type { BankWithdrawal } from "@postdated/sdk/bank";
import { useChainNow } from "../lib/hooks.ts";
import { formLasts } from "../lib/anchor-form.ts";
import { changeVenue, restoreAt as readRestoreAt } from "../lib/services.ts";
import { useVenue } from "../lib/useVenue.ts";
import { withSetupStep } from "../lib/demo-setup.ts";
import { net, pd } from "../lib/net.ts";
import { clearSession, loadSession, saveSession, type AttemptKind, type Session, type SessionReceipt } from "../lib/session.ts";
import { boardOf, type BoardCheque } from "./board.ts";

/** The story's cheque: Northwind owes Ada 2,000 USDC for December, due in 30 days. */
export const CHEQUE_AMOUNT = usdc(2000);
export const CHEQUE_DAYS = 30;
/** The same 2,000 USDC paid as three cheques, to the two accounts here that can be paid. The story follows the first. */
const TEAM = [
  { to: "receiver", amount: usdc(1200), days: CHEQUE_DAYS },
  { to: "receiver", amount: usdc(350), days: 60 },
  { to: "saver", amount: usdc(450), days: 90 },
] as const;

/** Cash now comes right after the cheque is written: it is what sets Postdated apart, so it is the first thing a visitor does with it. */
export const STEP_IDS = ["accounts", "write", "cash", "cancel", "clock", "settle", "saver", "guardian", "bank"] as const;
export type StepId = (typeof STEP_IDS)[number];

export interface Run {
  state: "idle" | "running" | "done" | "failed";
  hash?: string;
  error?: string;
  /** The contract error's name, when the failure was a refusal. */
  errorName?: string;
  /** The network let us down (timeout, RPC error), not the contract. */
  network?: boolean;
}

const idle: Run = { state: "idle" };
/** Settle tries again this often while the chain's clock catches up with the page's estimate. */
const NOT_DUE_RETRY_MS = 2500;
const NOT_DUE_TRIES = 6;
/** Reads of a settled cheque's transaction before it is shown without one. */
const TX_TRIES = 4;

/** What is happening to one of the cheques the story doesn't follow. */
export interface SideRun extends Run {
  id: string;
  what: "cash" | "settle" | AttemptKind;
}

export interface SaverPosition {
  shares: bigint;
  value: bigint;
  totalShares: bigint;
}

/** `memos`: one for each cheque of TEAM, and the first is also the memo of a cheque written alone. Keep the array stable. */
export function useTry(memos: readonly string[]) {
  const [session, setSession] = useState<Session>(loadSession);
  const update = useCallback((fn: (s: Session) => Session) => {
    setSession((s) => {
      const next = fn(s);
      saveSession(next);
      return next;
    });
  }, []);
  const addReceipt = useCallback((r: SessionReceipt) => update((s) => ({ ...s, receipts: [...(s.receipts ?? []), r] })), [update]);

  const demo = useMemo(() => (session.secrets ? new DemoAccounts(pd, session.secrets) : undefined), [session.secrets]);
  const { now, synced } = useChainNow();
  const daySeconds = net.daySeconds;

  // ---- the demo clock: day 0 is when the cheque was written ------------------------------
  const cheque = session.cheque;
  const start = cheque ? cheque.due - cheque.days * daySeconds : undefined;
  const day = start !== undefined ? Math.max(0, Math.min(cheque!.days, Math.floor((now - start) / daySeconds))) : undefined;
  const dueDay = cheque?.days ?? CHEQUE_DAYS;
  const isDue = cheque ? now >= cheque.due : false;
  /** Every cheque of a list payment, with where it is now. */
  const board = boardOf(session, now, daySeconds);
  /** With several cheques the clock runs on to the last one's date. */
  const clockDay = board.length ? Math.max(...board.map((c) => c.day)) : day;
  /** The demo day of a moment on this tab's wall clock, for the Ledger. */
  const dayAt = useCallback(
    (atMs: number) => (cheque ? Math.max(0, Math.min(cheque.days, Math.floor((atMs - cheque.writtenAt) / 1000 / daySeconds))) : undefined),
    [cheque, daySeconds],
  );

  // ---- balances, and which changed in the last step ---------------------------------------
  const [balances, setBalances] = useState<Partial<Record<Role, bigint>>>({});
  const [changed, setChanged] = useState<Set<Role>>(new Set());
  const latest = useRef<Partial<Record<Role, bigint>>>({});
  /** Balances when the current step started; a cell is marked when its balance differs from this. */
  const baseline = useRef<Partial<Record<Role, bigint>>>({});
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  /** Set once a step starts on this page; before that (after a reload) nothing is marked. */
  const begun = useRef(false);
  const beginStep = useCallback(() => {
    begun.current = true;
    baseline.current = { ...latest.current };
    setChanged(new Set());
  }, []);
  useEffect(() => {
    if (!demo) return;
    let live = true;
    Promise.allSettled(ROLES.map((r) => pd.usdcBalance(demo.address(r)))).then((rs) => {
      if (!live) return;
      const next = { ...latest.current };
      rs.forEach((r, i) => {
        if (r.status === "fulfilled") next[ROLES[i]!] = r.value;
      });
      latest.current = next;
      if (!begun.current) baseline.current = { ...next };
      setBalances(next);
      setChanged(new Set(ROLES.filter((r) => next[r] !== undefined && next[r] !== (baseline.current[r] ?? 0n))));
    });
    return () => {
      live = false;
    };
  }, [demo, tick]);
  const opened = !!session.progress.open;

  // ---- 1. accounts ------------------------------------------------------------------------
  const [setup, setSetup] = useState<Record<SetupStep, Run>>(
    () => Object.fromEntries(SETUP_STEPS.map((s) => [s, session.progress[s] ? { state: "done", hash: session.progress[s]!.hash } : idle])) as Record<SetupStep, Run>,
  );
  const setupDone = SETUP_STEPS.every((s) => session.progress[s]);
  const setupRunning = SETUP_STEPS.some((s) => setup[s].state === "running");
  const setupFailed = SETUP_STEPS.map((s) => setup[s]).find((r) => r.state === "failed");

  const openAccounts = useCallback(async () => {
    beginStep();
    const secrets = session.secrets ?? newDemoSecrets();
    if (!session.secrets) update((s) => ({ ...s, secrets }));
    const accounts = new DemoAccounts(pd, secrets);
    const onEvent = (e: SetupEvent) => {
      setSetup((prev) => ({ ...prev, [e.step]: { state: e.state, hash: e.hash, error: e.error?.message, network: e.error?.kind === "network" } }));
      if (e.state === "done") {
        update((s) => withSetupStep(s, secrets, e));
        refresh();
      }
    };
    try {
      await accounts.setup(onEvent, loadSession().progress);
    } catch {
      /* reported through onEvent */
    }
  }, [session.secrets, update, refresh, beginStep]);

  // ---- 2. write ---------------------------------------------------------------------------
  const [writing, setWriting] = useState<Run>(cheque ? { state: "done", hash: cheque.hash } : idle);
  /** Step 2's picker: Northwind pays Ada alone, or several people at once. */
  const [many, setMany] = useState(false);
  const plan = useMemo(() => (many ? TEAM.map((p, i) => ({ ...p, memo: memos[i]! })) : [{ to: "receiver" as const, amount: CHEQUE_AMOUNT, days: CHEQUE_DAYS, memo: memos[0]! }]), [many, memos]);
  const writeCheque = useCallback(async () => {
    if (!demo) return;
    beginStep();
    setWriting({ state: "running" });
    try {
      const start = await pd.dueIn(0);
      const payments = plan.map((p) => ({ to: demo.address(p.to), amount: p.amount, due: start + BigInt(p.days * daySeconds), memo: p.memo }));
      const r = many ? await pd.writeAll(demo.keys.payer, payments) : await pd.write(demo.keys.payer, payments[0]!).then((one) => ({ hash: one.hash, value: [one.value] }));
      const ids = r.value.map(String);
      const [first] = plan;
      const amount = plan.reduce((sum, p) => sum + p.amount, 0n).toString();
      const at = Date.now();
      update((s) => ({
        ...s,
        cheque: { id: ids[0]!, amount: first!.amount.toString(), due: Number(payments[0]!.due), days: first!.days, memo: first!.memo, hash: r.hash, writtenAt: at },
        team: many ? plan.map((p, i) => ({ ...p, id: ids[i]!, amount: p.amount.toString() })) : undefined,
        receipts: [...(s.receipts ?? []), many ? { kind: "team", hash: r.hash, at, count: ids.length, amount } : { kind: "write", hash: r.hash, at, id: ids[0], amount }],
      }));
      setWriting({ state: "done", hash: r.hash });
      refresh();
    } catch (e) {
      const err = toPostdatedError(many ? "batch" : "cheque", e);
      setWriting({ state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
    }
  }, [demo, many, plan, daySeconds, update, refresh, beginStep]);

  // ---- 4. the payer's cancel, refused (whoever holds the cheque now, it isn't the payer) ------
  const [cancelling, setCancelling] = useState<Run>(session.refusal ? { state: "done" } : idle);
  const tryCancel = useCallback(async () => {
    if (!demo || !cheque) return;
    beginStep();
    setCancelling({ state: "running" });
    try {
      const id = BigInt(cheque.id);
      // A visitor who took their time finds it due (PastDue) or already paid (NotOpen): refused all the same.
      const refusal = await pd.releaseRefusal(demo.keys.payer, id);
      if (!refusal) throw new PostdatedError("The contract would have let the payer cancel.", "contract", "cheque");
      update((s) => ({
        ...s,
        refusal: { label: refusal.label ?? refusal.errorName ?? "refused", name: refusal.errorName, code: refusal.code, message: refusal.message, at: Date.now() },
      }));
      // The story moves on now. The failed transaction joins the refusal when testnet has it.
      const tx = refusal.code ? await pd.sendRefused(demo.keys.payer, "release", id, refusal.code).catch(() => undefined) : undefined;
      if (tx) update((s) => (s.refusal && s.cheque?.id === cheque.id ? { ...s, refusal: { ...s.refusal, tx } } : s));
      setCancelling({ state: "done" });
    } catch (e) {
      const err = toPostdatedError("cheque", e);
      setCancelling({ state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
    }
  }, [demo, cheque, update, beginStep]);

  // ---- 3. Cash now --------------------------------------------------------------------------
  const [cashing, setCashing] = useState<Record<CashStep, Run>>(
    () => Object.fromEntries(CASH_STEPS.map((s) => [s, session.cash?.[s] ? { state: "done", hash: session.cash[s]!.hash } : idle])) as Record<CashStep, Run>,
  );
  const cashed = !!session.cash?.cash;
  const cashRunning = CASH_STEPS.some((s) => cashing[s].state === "running");
  const cashFailed = CASH_STEPS.map((s) => cashing[s]).find((r) => r.state === "failed");
  const cashNow = useCallback(async () => {
    if (!demo || !cheque) return;
    beginStep();
    setCashing((prev) => Object.fromEntries(CASH_STEPS.map((s) => [s, prev[s].state === "failed" ? idle : prev[s]])) as Record<CashStep, Run>);
    const onEvent = (e: CashEvent) => {
      if (e.state === "failed") console.warn(`Cash now ${e.step} failed:`, e.error?.message, e.error?.cause ?? "");
      setCashing((prev) => ({ ...prev, [e.step]: { state: e.state, hash: e.hash, error: e.error?.message, errorName: e.error?.errorName, network: e.error?.kind === "network" } }));
      if (e.state === "done") {
        update((s) => ({
          ...s,
          cash: { ...s.cash, [e.step]: { hash: e.hash ?? "", amount: e.amount?.toString() } },
          receipts: e.hash ? [...(s.receipts ?? []), { kind: e.step, hash: e.hash, at: Date.now(), id: cheque.id, amount: e.amount?.toString() }] : s.receipts,
        }));
        refresh();
      }
    };
    try {
      await demo.cashNow(BigInt(cheque.id), onEvent, loadSession().cash ?? {});
    } catch {
      /* reported through onEvent */
    }
  }, [demo, cheque, update, refresh, beginStep]);
  /** Ada waits instead: on to the cancel attempt, with Ada still the holder. */
  const skipCash = useCallback(() => update((s) => ({ ...s, waited: true })), [update]);

  // ---- 5. the clock -------------------------------------------------------------------------
  const runClock = useCallback(() => {
    beginStep();
    update((s) => ({ ...s, atClock: true }));
  }, [update, beginStep]);

  // ---- 6. settle ----------------------------------------------------------------------------
  const settled = !!session.settled;
  /**
   * Cheque `id` was settled without a press here: keep it with the transaction that did it. False while testnet's
   * events don't show that transaction yet, unless `anyway`. `pressed`: the visitor pressed Settle and someone else
   * was a moment quicker, so step 6 is done and has nothing more to tell them.
   */
  const recordSettled = useCallback(
    async (id: string, holder: SettleResult["holder"], anyway: boolean, pressed = false) => {
      const tx = await pd.settledBy(BigInt(id)).catch(() => undefined);
      if (!tx && !anyway) return false;
      update((s) => {
        const mine = s.cheque?.id === id;
        const c = s.team?.find((x) => x.id === id);
        if (mine ? s.settled : !c || c.closed) return s;
        const amount = mine ? s.cheque!.amount : c!.amount;
        const r: SessionReceipt = { kind: "settle", hash: tx?.hash ?? "", at: tx?.at ?? Date.now(), id, amount, who: holder, day: mine ? s.cheque!.days : c!.days, auto: true };
        return {
          ...s,
          ...(mine ? { settled: { hash: r.hash, holder, amount }, selfSettled: pressed ? ("seen" as const) : ("new" as const) } : { team: s.team!.map((x) => (x.id === id ? { ...x, closed: { hash: r.hash, holder } } : x)) }),
          receipts: [...(s.receipts ?? []), r],
        };
      });
      refresh();
      return true;
    },
    [update, refresh],
  );
  const [settling, setSettling] = useState<Run>(session.settled ? { state: "done", hash: session.settled.hash } : idle);
  const settle = useCallback(async () => {
    if (!demo || !cheque) return;
    beginStep();
    setSettling({ state: "running" });
    const onEvent = (e: SettleEvent) => {
      if (e.state === "done" && e.result) {
        const r = e.result;
        setSettling({ state: "done", hash: r.hash });
        if (!r.hash) return void recordSettled(cheque.id, r.holder, true, true);
        update((s) => ({ ...s, settled: r, receipts: [...(s.receipts ?? []), { kind: "settle", hash: r.hash, at: Date.now(), id: cheque.id, amount: r.amount }] }));
        refresh();
      }
    };
    // The page's clock is an estimate; the chain may be a ledger or two behind. NotDue then means "a moment".
    for (let i = 0; i < NOT_DUE_TRIES; i++) {
      try {
        await demo.settle(BigInt(cheque.id), onEvent);
        return;
      } catch (e) {
        const err = toPostdatedError("cheque", e);
        // NotOpen: someone else settled it in the same moment. The next try finds that out and says so.
        if ((err.errorName === "NotDue" || err.errorName === "NotOpen") && i < NOT_DUE_TRIES - 1) {
          await new Promise((r) => setTimeout(r, NOT_DUE_RETRY_MS));
          continue;
        }
        setSettling({ state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
        return;
      }
    }
  }, [demo, cheque, update, refresh, beginStep, recordSettled]);
  const seenSettled = useCallback(() => {
    beginStep();
    update((s) => ({ ...s, selfSettled: "seen" }));
  }, [beginStep, update]);

  // ---- the cheques the story doesn't follow: cash, settle, or try to break them ------------------
  const [side, setSide] = useState<SideRun | undefined>();
  const sideBusy = side?.state === "running";
  const cashSide = useCallback(
    async (c: BoardCheque) => {
      if (!demo) return;
      beginStep();
      const run = { id: c.id, what: "cash" as const };
      setSide({ ...run, state: "running" });
      const onEvent = (e: CashEvent) => {
        if (e.state !== "done") return;
        const landed = { hash: e.hash ?? "", amount: e.amount?.toString() };
        update((s) => ({
          ...s,
          // The saver's deposit is the story's too: it is made once, whichever cheque is cashed first.
          ...(e.step === "deposit" ? { cash: { ...s.cash, deposit: landed } } : { team: s.team?.map((x) => (x.id === c.id ? { ...x, cash: landed } : x)) }),
          receipts: e.hash ? [...(s.receipts ?? []), { kind: e.step, hash: e.hash, at: Date.now(), id: c.id, amount: landed.amount, who: c.to }] : s.receipts,
        }));
        refresh();
      };
      try {
        await demo.cashNow(BigInt(c.id), onEvent, { deposit: loadSession().cash?.deposit }, c.to);
        setSide(undefined);
      } catch (e) {
        const err = toPostdatedError("pool", e);
        setSide({ ...run, state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
      }
    },
    [demo, beginStep, update, refresh],
  );
  const settleSide = useCallback(
    async (c: BoardCheque) => {
      if (!demo) return;
      beginStep();
      const run = { id: c.id, what: "settle" as const };
      setSide({ ...run, state: "running" });
      for (let i = 0; ; i++) {
        try {
          const r = await demo.settle(BigInt(c.id), () => undefined);
          if (!r.hash) await recordSettled(c.id, r.holder, true);
          else {
            update((s) => ({
              ...s,
              team: s.team?.map((x) => (x.id === c.id ? { ...x, closed: { hash: r.hash, holder: r.holder } } : x)),
              receipts: [...(s.receipts ?? []), { kind: "settle", hash: r.hash, at: Date.now(), id: c.id, amount: r.amount, who: r.holder, day: c.days }],
            }));
            refresh();
          }
          return setSide(undefined);
        } catch (e) {
          const err = toPostdatedError("cheque", e);
          if ((err.errorName === "NotDue" || err.errorName === "NotOpen") && i < NOT_DUE_TRIES - 1) {
            await new Promise((r) => setTimeout(r, NOT_DUE_RETRY_MS));
            continue;
          }
          return setSide({ ...run, state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
        }
      }
    },
    [demo, beginStep, update, refresh, recordSettled],
  );
  /**
   * Ask the live contract for something it must refuse, then send it all the same: the answer shows at once, and the failed
   * transaction joins it for anyone to open. Without one (testnet was slow), the refusal still stands without a link.
   */
  const attempt = useCallback(
    async (c: BoardCheque, kind: AttemptKind) => {
      if (!demo) return;
      const run = { id: c.id, what: kind };
      setSide({ ...run, state: "running" });
      const id = BigInt(c.id);
      const { payer, receiver, saver } = demo.keys;
      try {
        const cashing = kind === "asSaver" ? saver : kind === "asReceiver" ? receiver : demo.keys[c.to];
        const [who, call, ask] =
          kind === "takeback"
            ? ([payer, "release", pd.releaseRefusal(payer, id)] as const)
            : kind === "early" || kind === "twice"
              ? ([payer, "settle", pd.settleRefusal(payer, id)] as const)
              : ([cashing, "cash_now", pd.cashRefusal(cashing, id)] as const);
        const no = await ask;
        // Only settling early can turn legal between the press and the answer: its date came.
        if (!no) throw new PostdatedError("The contract would allow that now.", "contract");
        const made = { id: c.id, kind, label: no.label ?? "", name: no.errorName, code: no.code, message: no.message, at: Date.now() };
        update((s) => ({ ...s, attempts: [...(s.attempts ?? []).filter((a) => a.id !== c.id || a.kind !== kind), made] }));
        const tx = no.code ? await pd.sendRefused(who, call, id, no.code).catch(() => undefined) : undefined;
        if (tx) update((s) => ({ ...s, attempts: s.attempts?.map((a) => (a.at === made.at && a.id === c.id ? { ...a, tx } : a)) }));
        setSide(undefined);
      } catch (e) {
        const err = toPostdatedError("cheque", e);
        setSide({ ...run, state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
      }
    },
    [demo, update],
  );

  // Cheques are settled a minute after their date by themselves. Watch for that, so the page never waits on one that
  // is already paid, and the story shows it with its transaction.
  const unpaid = cheque ? [...(settled ? [] : [cheque.id]), ...board.filter((c) => !c.story && c.state !== "paid" && c.state !== "returned").map((c) => c.id)].join(" ") : "";
  const anyDue = (!!cheque && !settled && isDue) || board.some((c) => c.state === "due");
  const pressing = useRef(false);
  pressing.current = settling.state === "running" || (side?.state === "running" && side.what === "settle");
  const txTries = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!unpaid) return;
    let live = true;
    let reading = false;
    const ids = unpaid.split(" ");
    const read = async () => {
      if (reading || pressing.current) return;
      reading = true;
      try {
        const cheques = await pd.getCheques(ids.map(BigInt));
        for (const c of cheques) {
          if (!live || pressing.current) return;
          const id = c.id.toString();
          if (c.status === Status.Settled) {
            const tries = (txTries.current[id] = (txTries.current[id] ?? 0) + 1);
            await recordSettled(id, c.holder === net.contracts.pool ? "pool" : c.holder === demo?.address("saver") ? "saver" : "receiver", tries >= TX_TRIES);
          } else if (c.status === Status.Released) {
            update((s) => ({ ...s, team: s.team?.map((x) => (x.id === id ? { ...x, closed: { hash: "", holder: "payer" as const } } : x)) }));
          }
        }
      } catch {
        /* the next read tries again */
      } finally {
        reading = false;
      }
    };
    void read();
    if (!anyDue) return () => void (live = false);
    const timer = setInterval(read, daySeconds * 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [unpaid, anyDue, demo, daySeconds, recordSettled, update]);

  // ---- 7. the saver withdraws ------------------------------------------------------------------
  const withdrawn = !!session.withdrawn;
  const deposited = session.cash?.deposit?.amount ? BigInt(session.cash.deposit.amount) : undefined;
  const [withdrawing, setWithdrawing] = useState<Run>(session.withdrawn ? { state: "done", hash: session.withdrawn.hash } : idle);
  const withdraw = useCallback(async () => {
    if (!demo) return;
    beginStep();
    setWithdrawing({ state: "running" });
    const onEvent = (e: WithdrawEvent) => {
      if (e.state === "failed") setWithdrawing({ state: "failed", error: e.error?.message, errorName: e.error?.errorName, network: e.error?.kind === "network" });
      if (e.state === "done" && e.result) {
        const r = e.result;
        update((s) => ({
          ...s,
          withdrawn: { ...r, deposited: s.cash?.deposit?.amount },
          receipts: r.hash ? [...(s.receipts ?? []), { kind: "withdraw", hash: r.hash, at: Date.now(), amount: r.amount }] : s.receipts,
        }));
        setWithdrawing({ state: "done", hash: r.hash });
        refresh();
      }
    };
    try {
      await demo.withdrawAll(onEvent);
    } catch (e) {
      const err = toPostdatedError("pool", e);
      setWithdrawing({ state: "failed", error: err.message, errorName: err.errorName, network: err.kind === "network" });
    }
  }, [demo, update, refresh, beginStep]);

  // ---- where the visitor is ---------------------------------------------------------------------
  const current: StepId = !setupDone
    ? "accounts"
    : !cheque
      ? "write"
      : !cashed && !session.waited
        ? "cash"
        : !session.refusal
          ? "cancel"
          : !settled && (!session.atClock || !isDue)
            ? "clock"
            : !settled || session.selfSettled === "new"
              ? "settle"
              : !withdrawn && deposited !== undefined
                ? "saver"
                : !session.atBank && !session.bank && !session.bankSkipped
                  ? "guardian"
                  : "bank";
  const clockRunning = current === "clock" && !!session.atClock;

  // ---- live reads: the Cash now quote while the cheque is open, the saver's position in step 7 -----
  const [quote, setQuote] = useState<{ q: Quote; day: number } | undefined>();
  const [quoteFailed, setQuoteFailed] = useState(false);
  const [rateBps, setRateBps] = useState<number | undefined>();
  const quoting = !!cheque && !settled && !isDue;
  const dayRef = useRef(day);
  dayRef.current = day;
  useEffect(() => {
    if (!quoting || !cheque) return;
    let live = true;
    const read = () =>
      pd
        .quote(BigInt(cheque.id))
        .then((q) => live && (setQuote({ q, day: dayRef.current ?? 0 }), setQuoteFailed(false)))
        .catch(() => live && setQuoteFailed(true));
    read();
    // Once per demo day: the price only moves with the date.
    const timer = setInterval(read, daySeconds * 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [quoting, cheque, daySeconds]);
  useEffect(() => {
    // Read once the cheque exists, so the quote has its rate by the time Cash now is on screen.
    if (!cheque || rateBps !== undefined) return;
    pd.poolRateBps().then(setRateBps).catch(() => undefined);
  }, [cheque, rateBps]);

  const [position, setPosition] = useState<SaverPosition | undefined>();
  const [positionFailed, setPositionFailed] = useState(false);
  useEffect(() => {
    if (current !== "saver" || !demo) return;
    let live = true;
    const read = () =>
      pd
        .saverPosition(demo.address("saver"))
        .then((p) => live && (setPosition(p), setPositionFailed(false)))
        .catch(() => live && setPositionFailed(true));
    read();
    const timer = setInterval(read, daySeconds * 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [current, demo, daySeconds]);

  // ---- 8. the safety drill: the Blend pool goes on ice ---------------------------------------------------------------
  const onGuardian = current === "guardian";
  // The pool panel shows from the clock on; the guardian step reads faster, to catch the guardian's move.
  const poolOnScreen = onGuardian || current === "clock" || current === "settle" || current === "saver";
  const { venue, failed: venueFailed, refresh: refreshVenue } = useVenue(poolOnScreen, onGuardian ? 2000 : 5000);
  const [icing, setIcing] = useState<Run>(session.guardian ? { state: "done", hash: session.guardian.iceTx } : idle);
  const [activating, setActivating] = useState<Run>(idle);
  /** Seconds until the demo admin takes another change, after a 429. */
  const [waitUntil, setWaitUntil] = useState<number | undefined>();
  const [restoreAt, setRestoreAt] = useState<number | undefined>();
  const change = useCallback(
    async (status: "ice" | "active", set: (r: Run) => void) => {
      set({ state: "running" });
      const r = await changeVenue(status);
      if (r.ok) {
        setWaitUntil(undefined);
        setRestoreAt(r.restoreAt);
        set({ state: "done", hash: r.tx });
        refreshVenue();
        return r;
      }
      if ("retryAfter" in r) {
        setWaitUntil(Date.now() + r.retryAfter * 1000);
        set(idle);
      } else set({ state: "failed", network: true });
      return undefined;
    },
    [refreshVenue],
  );
  const putOnIce = useCallback(async () => {
    beginStep();
    const iceAt = Date.now();
    const r = await change("ice", setIcing);
    if (!r) return;
    update((s) => ({
      ...s,
      guardian: { iceAt, iceTx: r.tx },
      receipts: r.tx ? [...(s.receipts ?? []), { kind: "ice", hash: r.tx, at: iceAt }] : s.receipts,
    }));
  }, [beginStep, change, update]);
  const toBankStep = useCallback(() => {
    beginStep();
    update((s) => ({ ...s, atBank: true }));
  }, [beginStep, update]);
  const makeActive = useCallback(() => void change("active", setActivating), [change]);
  useEffect(() => {
    if (!onGuardian || restoreAt !== undefined) return;
    readRestoreAt().then((t) => t && setRestoreAt(t));
  }, [onGuardian, restoreAt]);

  // Once the venue is on ice and empty, find the guardian's unpark and ask the pool for a park on its behalf.
  const guardianAddr = useRef<string | undefined>(undefined);
  const checking = useRef(false);
  const g = session.guardian;
  useEffect(() => {
    if (!onGuardian || !g || g.refusal || !venue || venue.status <= 1 || venue.parked !== 0n || checking.current) return;
    checking.current = true;
    (async () => {
      try {
        guardianAddr.current ??= await pd.poolGuardian();
        const unpark = venue.moves.find((m) => m.kind === "unpark" && m.at * 1000 >= g.iceAt - 10_000);
        const err = await pd.parkRefusal(guardianAddr.current, usdc(1000));
        if (!err) return; // active again already; the next read decides
        update((s) => ({
          ...s,
          guardian: { ...s.guardian!, unparkTx: unpark?.tx, unparked: unpark?.amount.toString(), refusal: { label: err.label ?? "", name: err.errorName, message: err.message, at: Date.now() } },
          receipts:
            unpark && !(s.receipts ?? []).some((r) => r.hash === unpark.tx)
              ? [...(s.receipts ?? []), { kind: "unpark", hash: unpark.tx, at: unpark.at * 1000, amount: unpark.amount.toString() }]
              : s.receipts,
        }));
        refresh();
      } catch {
        /* the next read tries again */
      } finally {
        checking.current = false;
      }
    })();
  }, [onGuardian, g, venue, update, refresh]);

  // ---- 9. Ada withdraws to a bank --------------------------------------------------------------------
  const [banking, setBanking] = useState<Run>(session.bank?.completed ? { state: "done" } : idle);
  /** The browser blocked the anchor's window; its form is opened from a link instead. */
  const [formBlocked, setFormBlocked] = useState(false);
  /** The anchor's window. Undefined after a reload: a window left from before can't be followed. */
  const formWindow = useRef<Window | undefined>(undefined);
  const [formOpen, setFormOpen] = useState(false);
  const bankRun = useRef<BankWithdrawal | undefined>(undefined);
  const bankBusy = useRef(false);
  /** `window_`: the anchor's window, opened by the click itself (browsers block it any later). */
  const runBank = useCallback(
    async (window_: Window | null | undefined, fresh = false) => {
      if (!demo || !net.anchor || bankBusy.current) return;
      bankBusy.current = true;
      let mine: BankWithdrawal | undefined;
      setBanking({ state: "running" });
      try {
        const { BankWithdrawal, testAnchor } = await import("@postdated/sdk/bank");
        const key = demo.keys.receiver;
        mine = new BankWithdrawal(pd, key, testAnchor(key, net.anchor), fresh ? {} : (loadSession().bank ?? {}), (bank) => {
          update((s) => ({
            ...s,
            bank,
            receipts:
              bank.paid && bank.pay && !(s.receipts ?? []).some((r) => r.hash === bank.pay!.hash)
                ? [...(s.receipts ?? []), { kind: "bank", hash: bank.pay.hash, at: Date.now(), amount: bank.pay.amount }]
                : s.receipts,
          }));
          if (bank.paid) refresh();
        });
        bankRun.current = mine;
        const url = await mine.open();
        if (window_ && !window_.closed) window_.location.replace(url);
        const end = await mine.finish();
        if (end.completed) setBanking({ state: "done" });
      } catch (e) {
        if (bankRun.current !== mine) return; // started over meanwhile
        const err = toPostdatedError(undefined, e);
        setBanking({ state: "failed", error: err.message, errorName: err.errorName, network: true });
        // The anchor closed this withdrawal: the next try is a new one.
        if (err.errorName && err.errorName !== "AnchorTimeout") update((s) => ({ ...s, bank: undefined }));
      } finally {
        if (bankRun.current === mine) bankBusy.current = false;
      }
    },
    [demo, update, refresh],
  );
  const toBank = useCallback(() => {
    beginStep();
    if (loadSession().bank?.paid) return void runBank(undefined); // only the anchor's answer is missing
    const w = window.open("", "pd-anchor", "popup,width=520,height=780");
    setFormBlocked(!w);
    if (w) {
      try {
        w.opener = null; // the anchor's page gets no handle on this one
      } catch {
        /* a window left from an earlier try, already on the anchor's site */
      }
    }
    formWindow.current = w ?? undefined;
    setFormOpen(!!w);
    // Pressed again because the form was closed: the same form while its link lasts, else a new withdrawal.
    const b = loadSession().bank;
    const used = !!b?.url && !b.pay && !formLasts(b.url);
    if (bankBusy.current && b?.url && !used) return w?.location.replace(b.url);
    if (used) {
      bankRun.current?.stop();
      bankRun.current = undefined;
      bankBusy.current = false;
    }
    void runBank(w, used);
  }, [beginStep, runBank]);
  // Notice when the visitor closes the form. They may have just submitted it, so give the anchor a moment to say so.
  useEffect(() => {
    if (!formOpen) return;
    let closedAt = 0;
    const timer = setInterval(() => {
      if (!formWindow.current?.closed) return;
      closedAt ||= Date.now();
      if (Date.now() - closedAt > 4000) setFormOpen(false);
    }, 500);
    return () => clearInterval(timer);
  }, [formOpen]);
  const skipBank = useCallback(() => {
    bankRun.current?.stop();
    update((s) => ({ ...s, bankSkipped: true }));
  }, [update]);
  // After a reload mid-withdrawal, carry on watching. The form's own link is on screen if it is still needed.
  useEffect(() => {
    const b = loadSession().bank;
    if (current === "bank" && b?.id && !b.completed && !bankBusy.current) void runBank(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startOver = useCallback(() => {
    bankRun.current?.stop();
    bankRun.current = undefined;
    bankBusy.current = false;
    setBanking(idle);
    setFormBlocked(false);
    setFormOpen(false);
    clearSession();
    setSession({ progress: {} });
    setSetup(Object.fromEntries(SETUP_STEPS.map((s) => [s, idle])) as Record<SetupStep, Run>);
    setWriting(idle);
    setMany(false);
    setCancelling(idle);
    setCashing(Object.fromEntries(CASH_STEPS.map((s) => [s, idle])) as Record<CashStep, Run>);
    setSettling(idle);
    setWithdrawing(idle);
    setIcing(idle);
    setActivating(idle);
    setSide(undefined);
    txTries.current = {};
    setQuote(undefined);
    setPosition(undefined);
    setBalances({});
    setChanged(new Set());
    latest.current = {};
    baseline.current = {};
  }, []);

  return {
    session,
    demo,
    now,
    synced,
    day,
    clockDay,
    board,
    side,
    sideBusy,
    /** A payment the story is making now: the other cheques wait for it. */
    storyBusy: cashRunning || cancelling.state === "running" || settling.state === "running" || withdrawing.state === "running" || (!!session.bank?.pay && !session.bank.paid),
    dueDay,
    isDue,
    dayAt,
    balances,
    changed,
    opened,
    current,
    clockRunning,
    setup,
    setupDone,
    setupRunning,
    setupFailed,
    writing,
    many,
    plan,
    cancelling,
    cashing,
    cashed,
    cashRunning,
    cashFailed,
    settled,
    settling,
    withdrawn,
    withdrawing,
    deposited,
    quote,
    quoteFailed,
    rateBps,
    position,
    positionFailed,
    venue,
    venueFailed,
    icing,
    activating,
    waitUntil,
    restoreAt,
    banking,
    formBlocked,
    formOpen,
    actions: { openAccounts, setMany, writeCheque, tryCancel, cashNow, skipCash, runClock, settle, seenSettled, cashSide, settleSide, attempt, withdraw, putOnIce, makeActive, toBankStep, toBank, skipBank, startOver },
  };
}

export type TryState = ReturnType<typeof useTry>;
