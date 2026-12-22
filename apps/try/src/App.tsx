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
  type CashEvent,
  type CashStep as CashStepId,
  type Quote,
  type Role,
  type SettleEvent,
  type WithdrawEvent,
  type SetupEvent,
  type SetupStep,
} from "@postdated/sdk";
import { Cheque } from "./components/Cheque.tsx";
import { Masthead } from "./components/Masthead.tsx";
import { Rail, STOPS, type Stop } from "./components/Rail.tsx";
import { Wallets } from "./components/Wallets.tsx";
import { Toasts, type Toast } from "./components/Toasts.tsx";
import { ReceiptsDrawer, type Receipt } from "./components/ReceiptsDrawer.tsx";
import { AccountsStep } from "./components/steps/Accounts.tsx";
import { WriteStep, type Draft } from "./components/steps/Write.tsx";
import { CancelStep } from "./components/steps/Cancel.tsx";
import { CashStep, type CashFailure } from "./components/steps/Cash.tsx";
import { ClockStep } from "./components/steps/Clock.tsx";
import { SaverStep, slicePct, type Position } from "./components/steps/Saver.tsx";
import { Arrow } from "./components/steps/Accounts.tsx";
import { TxLink } from "./components/TxLink.tsx";
import { useChainNow, useLiveFigures } from "./lib/hooks.ts";
import { deployments, net, pd } from "./lib/net.ts";
import { clearSession, loadSession, saveSession, type SessionReceipt, type Session } from "./lib/session.ts";
import { I18nProvider, useI18n, type Key } from "./i18n/index.tsx";

export type StepState = { state: "idle" | "running" | "done" | "failed"; hash?: string; error?: string };

const DEFAULT_DRAFT = { amount: "2000", days: 30 };
const PANEL_TITLE: Partial<Record<Stop, Key>> = { accounts: "accounts.title", write: "write.title", cancel: "cancel.title", cash: "cash.title", clock: "clock.title", saver: "saver.title" };
/** Settle tries again this often while the chain's clock catches up with the page's estimate. */
const NOT_DUE_RETRY_MS = 2500;
const NOT_DUE_TRIES = 6;
/** How often the Cash now quote is re-read while it is on screen. */
const QUOTE_EVERY_MS = 4000;

export function App() {
  return (
    <I18nProvider>
      <Try />
    </I18nProvider>
  );
}

function Try() {
  const { t, money, parseMoney, days, duration, utc } = useI18n();
  const [session, setSession] = useState<Session>(loadSession);
  const update = useCallback((fn: (s: Session) => Session) => {
    setSession((s) => {
      const next = fn(s);
      saveSession(next);
      return next;
    });
  }, []);

  const demo = useMemo(() => (session.secrets ? new DemoAccounts(pd, session.secrets) : undefined), [session.secrets]);
  const { now, synced } = useChainNow();

  // ---- confirmations -------------------------------------------------------------
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)), []);
  const receiptText = useCallback(
    (r: SessionReceipt) =>
      r.kind === "write" || r.kind === "deposit" || r.kind === "cash" || r.kind === "settle" || r.kind === "withdraw"
        ? t(`receipts.${r.kind}`, { id: r.id ?? "", amount: money(BigInt(r.amount ?? "0"), 2, 2) })
        : t(`receipts.${r.kind}` as Key),
    [t, money],
  );
  const confirm = useCallback(
    (r: SessionReceipt) => {
      const id = ++toastId.current;
      setToasts((ts) => [...ts.slice(-2), { id, text: receiptText(r), hash: r.hash }]);
      setTimeout(() => dismiss(id), 6000);
    },
    [receiptText, dismiss],
  );

  // ---- live reads -------------------------------------------------------------------
  const [balances, setBalances] = useState<Partial<Record<Role, bigint>>>({});
  const [balanceTick, setBalanceTick] = useState(0);
  const refreshBalances = useCallback(() => setBalanceTick((n) => n + 1), []);
  useEffect(() => {
    if (!demo) return;
    let live = true;
    Promise.allSettled(ROLES.map((r) => pd.usdcBalance(demo.address(r)))).then((rs) => {
      if (!live) return;
      setBalances((prev) => ({ ...prev, ...Object.fromEntries(rs.flatMap((r, i) => (r.status === "fulfilled" ? [[ROLES[i], r.value]] : []))) }));
    });
    return () => {
      live = false;
    };
  }, [demo, balanceTick]);
  const figures = useLiveFigures(balanceTick);

  // ---- step 1: accounts ---------------------------------------------------------------
  const [steps, setSteps] = useState<Record<SetupStep, StepState>>(
    () =>
      Object.fromEntries(SETUP_STEPS.map((s) => [s, session.progress[s] ? { state: "done", hash: session.progress[s]!.hash } : { state: "idle" }])) as Record<
        SetupStep,
        StepState
      >,
  );
  const setupDone = SETUP_STEPS.every((s) => session.progress[s]);
  const setupRunning = SETUP_STEPS.some((s) => steps[s].state === "running");
  const setupFailed = SETUP_STEPS.find((s) => steps[s].state === "failed");

  const openAccounts = useCallback(async () => {
    const secrets = session.secrets ?? newDemoSecrets();
    if (!session.secrets) update((s) => ({ ...s, secrets }));
    const accounts = new DemoAccounts(pd, secrets);
    const onEvent = (e: SetupEvent) => {
      setSteps((prev) => ({ ...prev, [e.step]: { state: e.state, hash: e.hash, error: e.error?.message } }));
      if (e.state === "done") {
        const receipt: SessionReceipt | undefined = e.hash ? { kind: e.step, hash: e.hash, at: Date.now() } : undefined;
        update((s) => ({
          ...s,
          secrets,
          progress: { ...s.progress, [e.step]: { hash: e.hash ?? "", amount: e.amount?.toString() } },
          receipts: receipt ? [...(s.receipts ?? []), receipt] : s.receipts,
        }));
        if (receipt) confirm(receipt);
        refreshBalances();
      }
    };
    try {
      await accounts.setup(onEvent, loadSession().progress);
    } catch {
      /* reported through onEvent */
    }
  }, [session.secrets, update, refreshBalances, confirm]);

  // ---- step 2: write --------------------------------------------------------------------
  // The memo follows the page language until the visitor types their own.
  const [draftState, setDraftState] = useState<{ amount: string; days: number; memo?: string }>(DEFAULT_DRAFT);
  const draft: Draft = { amount: draftState.amount, days: draftState.days, memo: draftState.memo ?? t("write.defaultMemo") };
  const [writing, setWriting] = useState<StepState>({ state: session.cheque ? "done" : "idle" });
  const draftUnits = useMemo(() => parseMoney(draft.amount), [draft.amount, parseMoney]);

  const writeCheque = useCallback(async () => {
    if (!demo || !draftUnits) return;
    setWriting({ state: "running" });
    try {
      const due = await pd.dueIn(draft.days);
      const memo = draft.memo.trim();
      const r = await pd.write(demo.keys.payer, { to: demo.address("receiver"), amount: draftUnits, due, memo });
      const receipt: SessionReceipt = { kind: "write", hash: r.hash, at: Date.now(), id: r.value.toString(), amount: draftUnits.toString() };
      update((s) => ({
        ...s,
        cheque: { id: r.value.toString(), amount: draftUnits.toString(), due: Number(due), days: draft.days, memo, hash: r.hash, writtenAt: Date.now() },
        receipts: [...(s.receipts ?? []), receipt],
      }));
      setWriting({ state: "done", hash: r.hash });
      confirm(receipt);
      refreshBalances();
    } catch (e) {
      setWriting({ state: "failed", error: toPostdatedError("cheque", e).message });
    }
  }, [demo, draft.days, draft.memo, draftUnits, update, refreshBalances, confirm]);

  // ---- step 3: the cancel attempt -----------------------------------------------------------
  const [cancelling, setCancelling] = useState<StepState>({ state: session.refusal ? "done" : "idle" });
  const [stillOpen, setStillOpen] = useState<{ open: boolean; holderIsReceiver: boolean } | undefined>();
  const attemptCancel = useCallback(async () => {
    if (!demo || !session.cheque) return;
    setCancelling({ state: "running" });
    try {
      const id = BigInt(session.cheque.id);
      const refusal = await pd.releaseRefusal(demo.keys.payer, id);
      if (!refusal) throw new PostdatedError(t("cancel.broken"), "contract");
      const c = await pd.getCheque(id);
      setStillOpen({ open: c.status === Status.Open, holderIsReceiver: c.holder === demo.address("receiver") });
      update((s) => ({
        ...s,
        refusal: { label: refusal.label ?? refusal.errorName ?? "refused", name: refusal.errorName, message: refusal.message, at: Date.now() },
      }));
      setCancelling({ state: "done" });
    } catch (e) {
      setCancelling({ state: "failed", error: toPostdatedError("cheque", e).message });
    }
  }, [demo, session.cheque, update, t]);

  useEffect(() => {
    // After a reload, re-read the cheque so the refusal states the live status.
    if (!demo || !session.cheque || !session.refusal || stillOpen) return;
    pd.getCheque(BigInt(session.cheque.id))
      .then((c) => setStillOpen({ open: c.status === Status.Open, holderIsReceiver: c.holder === demo.address("receiver") }))
      .catch(() => undefined);
  }, [demo, session.cheque, session.refusal, stillOpen]);

  // ---- step 4: Cash now ----------------------------------------------------------------------
  const [cashSteps, setCashSteps] = useState<Record<CashStepId, StepState>>(
    () =>
      Object.fromEntries(CASH_STEPS.map((s) => [s, session.cash?.[s] ? { state: "done", hash: session.cash[s]!.hash } : { state: "idle" }])) as Record<
        CashStepId,
        StepState
      >,
  );
  const [cashFailed, setCashFailed] = useState<CashFailure | undefined>();
  const cashed = !!session.cash?.cash;

  const cashNow = useCallback(async () => {
    const c = session.cheque;
    if (!demo || !c) return;
    setCashFailed(undefined);
    const onEvent = (e: CashEvent) => {
      setCashSteps((prev) => ({ ...prev, [e.step]: { state: e.state, hash: e.hash, error: e.error?.message } }));
      if (e.state === "failed") setCashFailed({ message: e.error?.message ?? "", name: e.error?.errorName });
      if (e.state === "done") {
        const receipt: SessionReceipt | undefined = e.hash ? { kind: e.step, hash: e.hash, at: Date.now(), id: c.id, amount: e.amount?.toString() } : undefined;
        update((s) => ({
          ...s,
          cash: { ...s.cash, [e.step]: { hash: e.hash ?? "", amount: e.amount?.toString() } },
          receipts: receipt ? [...(s.receipts ?? []), receipt] : s.receipts,
        }));
        if (receipt) confirm(receipt);
        refreshBalances();
      }
    };
    try {
      await demo.cashNow(BigInt(c.id), onEvent, loadSession().cash ?? {});
    } catch {
      /* reported through onEvent */
    }
  }, [demo, session.cheque, update, confirm, refreshBalances]);

  // ---- step 5: the due date -------------------------------------------------------------------
  const [settling, setSettling] = useState<StepState>({ state: session.settled ? "done" : "idle" });
  const settled = !!session.settled;

  const settle = useCallback(async () => {
    const c = session.cheque;
    if (!demo || !c) return;
    const onEvent = (e: SettleEvent) => {
      if (e.state === "running") setSettling({ state: "running" });
      if (e.state === "done" && e.result) {
        const r = e.result;
        const receipt: SessionReceipt | undefined = r.hash ? { kind: "settle", hash: r.hash, at: Date.now(), id: c.id, amount: r.amount } : undefined;
        update((s) => ({ ...s, settled: r, receipts: receipt ? [...(s.receipts ?? []), receipt] : s.receipts }));
        setSettling({ state: "done", hash: r.hash });
        if (receipt) confirm(receipt);
        refreshBalances();
      }
    };
    // The page's clock is an estimate; the chain may be a ledger or two behind it. NotDue then means "a moment".
    for (let i = 0; i < NOT_DUE_TRIES; i++) {
      try {
        await demo.settle(BigInt(c.id), onEvent);
        return;
      } catch (e) {
        const err = toPostdatedError("cheque", e);
        if (err.errorName === "NotDue" && i < NOT_DUE_TRIES - 1) {
          await new Promise((r) => setTimeout(r, NOT_DUE_RETRY_MS));
          continue;
        }
        setSettling({ state: "failed", error: err.errorName === "NotDue" ? t("clock.notYet") : err.message });
        return;
      }
    }
  }, [demo, session.cheque, update, confirm, refreshBalances, t]);

  // ---- step 6: the saver withdraws ----------------------------------------------------------------
  const [withdrawing, setWithdrawing] = useState<StepState>({ state: session.withdrawn ? "done" : "idle" });
  const withdrawn = !!session.withdrawn;
  const deposited = session.cash?.deposit?.amount ? BigInt(session.cash.deposit.amount) : undefined;
  const [position, setPosition] = useState<Position | undefined>();
  const [positionFailed, setPositionFailed] = useState(false);

  const withdraw = useCallback(async () => {
    if (!demo) return;
    // The slice is read before the shares burn; afterwards the saver holds none.
    const before = await pd.saverPosition(demo.address("saver")).catch(() => undefined);
    const onEvent = (e: WithdrawEvent) => {
      if (e.state === "running") setWithdrawing({ state: "running" });
      if (e.state === "failed") setWithdrawing({ state: "failed", error: e.error?.message });
      if (e.state === "done" && e.result) {
        const r = e.result;
        const w = {
          ...r,
          deposited: session.cash?.deposit?.amount,
          pct: before && before.shares > 0n ? slicePct(before.shares, before.totalShares) : undefined,
        };
        const receipt: SessionReceipt | undefined = r.hash ? { kind: "withdraw", hash: r.hash, at: Date.now(), amount: r.amount } : undefined;
        update((s) => ({ ...s, withdrawn: w, receipts: receipt ? [...(s.receipts ?? []), receipt] : s.receipts }));
        setWithdrawing({ state: "done", hash: r.hash });
        if (receipt) confirm(receipt);
        refreshBalances();
      }
    };
    try {
      await demo.withdrawAll(onEvent);
    } catch {
      /* reported through onEvent */
    }
  }, [demo, session.cash, update, confirm, refreshBalances]);

  const startOver = useCallback(() => {
    clearSession();
    setSession({ progress: {} });
    setSteps(Object.fromEntries(SETUP_STEPS.map((s) => [s, { state: "idle" }])) as Record<SetupStep, StepState>);
    setWriting({ state: "idle" });
    setCancelling({ state: "idle" });
    setStillOpen(undefined);
    setCashSteps(Object.fromEntries(CASH_STEPS.map((s) => [s, { state: "idle" }])) as Record<CashStepId, StepState>);
    setCashFailed(undefined);
    setSettling({ state: "idle" });
    setWithdrawing({ state: "idle" });
    setPosition(undefined);
    setBalances({});
    setDraftState(DEFAULT_DRAFT);
    setToasts([]);
  }, []);

  // ---- where the visitor is -------------------------------------------------------------------
  const cheque = session.cheque;
  const current: Stop = !setupDone
    ? "accounts"
    : !cheque
      ? "write"
      : !session.refusal
        ? "cancel"
        : !cashed && !session.atClock
          ? "cash"
          : !settled
            ? "clock"
            : !withdrawn
              ? "saver"
              : "guardian";
  // Each result stays on screen until the visitor moves on; the settle result stays until the saver stop is built.
  const panelStop: Stop =
    current === "cash" && !session.atCash ? "cancel" : current === "clock" && !session.atClock
        ? "cash"
        : current === "saver" && !session.atSaver
          ? "clock"
          : current === "guardian"
            ? "saver"
            : current;
  const done = new Set<Stop>();
  if (setupDone) done.add("accounts");
  if (cheque) done.add("write");
  if (session.refusal) done.add("cancel");
  if (cashed) done.add("cash");
  if (settled) done.add("clock");
  if (withdrawn) done.add("saver");

  const dueLeft = cheque ? cheque.due - now : undefined;

  // One plain sentence of the story for where the visitor is: Ada, her client, and the cheque between them.
  const paidAmount = session.cash?.cash?.amount;
  const story: { key: Key; vars?: Record<string, string> } = !setupDone
    ? { key: "story.blank" }
    : !cheque
      ? { key: "story.draft" }
      : session.withdrawn
        ? {
            key: "story.withdrawn",
            vars: {
              in: deposited !== undefined ? money(deposited, 2, 2) : "—",
              out: session.withdrawn.amount ? money(BigInt(session.withdrawn.amount), 2, 2) : "—",
            },
          }
        : session.settled && session.atSaver
        ? { key: "story.saver" }
        : session.settled
        ? {
            key: session.settled.holder === "pool" ? "story.settled" : "story.settledReceiver",
            vars: { face: money(BigInt(session.settled.amount), 2, 2) },
          }
        : cashed
        ? { key: "story.cashed", vars: { paid: paidAmount ? money(BigInt(paidAmount), 2, 2) : "—" } }
        : session.refusal
          ? { key: dueLeft !== undefined && dueLeft <= 0 ? "story.due" : "story.refused" }
          : { key: "story.written" };

  // Live quote while Cash now is on screen. Never cached: the price rises as the due date nears.
  const [quote, setQuote] = useState<Quote | undefined>();
  const [quoteFailed, setQuoteFailed] = useState(false);
  const quoting = panelStop === "cash" && !cashed && !!cheque;
  useEffect(() => {
    if (!quoting || !cheque) return;
    let live = true;
    const read = () =>
      pd
        .quote(BigInt(cheque.id))
        .then((q) => live && (setQuote(q), setQuoteFailed(false)))
        .catch(() => live && setQuoteFailed(true));
    read();
    const timer = setInterval(read, QUOTE_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [quoting, cheque]);
  // The saver's position, read live while step 6 is on screen.
  const watching = panelStop === "saver" && !withdrawn && !!demo && deposited !== undefined;
  useEffect(() => {
    if (!watching || !demo) return;
    let live = true;
    const read = () =>
      pd
        .saverPosition(demo.address("saver"))
        .then((p) => live && (setPosition(p), setPositionFailed(false)))
        .catch(() => live && setPositionFailed(true));
    read();
    const timer = setInterval(read, QUOTE_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [watching, demo]);
  const clockNote = t("cheque.clock", { s: net.daySeconds });
  const dueClock = cheque ? `${t("cheque.dueAt", { time: utc(cheque.due) })} · ${clockNote}` : clockNote;

  const mine: Receipt[] = (session.receipts ?? [])
    .filter((r) => r.kind)
    .slice()
    .reverse()
    .map((r) => ({ text: receiptText(r), hash: r.hash, at: r.at }));
  const deploys: Receipt[] = (["cheque", "pool", "tap"] as const).flatMap((name) => {
    const c = deployments.contracts[name];
    return c.deploy_tx ? [{ text: t("receipts.deployed", { name }), hash: c.deploy_tx }] : [];
  });
  const [drawer, setDrawer] = useState(false);

  // The receiver and saver exist once the payer has opened them.
  const addresses: Partial<Record<Role, string>> = !demo
    ? {}
    : session.progress.open
      ? { payer: demo.address("payer"), receiver: demo.address("receiver"), saver: demo.address("saver") }
      : { payer: demo.address("payer") };

  return (
    <div className="app">
      <Masthead now={now} synced={synced} daySeconds={net.daySeconds} />

      <main className={`main${session.secrets ? " is-focus" : ""}`}>
        <section className="intro">
          <div className="intro__head">
          <p className="kicker">
            <span className="kicker__dot" aria-hidden="true" />
            {t("hero.kicker")}
          </p>
          <h1 className="title">
            <span className="title__line">{t("hero.title1")}</span>{" "}
            <span className="title__line title__line--u">
              {t("hero.title2")}
              <svg className="title__swash" viewBox="0 0 300 18" preserveAspectRatio="none" aria-hidden="true">
                <path d="M3 12.5C48 6.5 93 4.8 140 6.2c40 1.2 82 4.4 157-1.6" />
              </svg>
            </span>
          </h1>
          </div>
          <p className="lede">{t("hero.lede")}</p>
        </section>

        <Rail current={current} done={done} />

        <section className="stage" aria-label={t("rail.label")}>
          <p className="story" aria-live="polite">
            <span className="story__label">{t("story.label")}</span>
            <span className="story__text" key={story.key}>
              {t(story.key, story.vars)}
            </span>
          </p>
          <Cheque
            ink={cheque ? "ink" : "pencil"}
            number={cheque?.id}
            payee={addresses.receiver}
            payer={addresses.payer}
            amount={cheque ? BigInt(cheque.amount) : draftUnits}
            memo={cheque?.memo ?? draft.memo}
            dueDays={cheque?.days ?? draft.days}
            dueClock={dueClock}
            contractId={net.contracts.cheque}
            writtenHash={cheque?.hash}
            refused={session.refusal ? { label: session.refusal.label } : undefined}
            cashed={cashed ? { paid: paidAmount ? money(BigInt(paidAmount), 2, 2) : "" } : undefined}
            settled={settled}
          />
          <p className="caption">
            <span className="caption__dot" aria-hidden="true" />
            {cheque && settled
              ? t("caption.settled", { id: cheque.id })
              : cheque
              ? dueLeft !== undefined && dueLeft > 0
                ? t(cashed ? "caption.cashed" : "caption.written", { id: cheque.id, days: days(dueLeft, net.daySeconds), real: duration(dueLeft) })
                : t("caption.dueNow", { id: cheque.id })
              : setupDone
                ? t("caption.draft")
                : t("caption.blank")}
          </p>
          <Wallets addresses={addresses} balances={balances} locked={cheque ? (settled ? 0n : BigInt(cheque.amount)) : undefined} />
        </section>

        <section className={`panel panel--${panelStop}`} aria-labelledby="panel-title">
          <header className="panel__head">
            <span className="panel__step">{t("step.of", { n: STOPS.indexOf(panelStop) + 1, total: STOPS.length })}</span>
            <h2 id="panel-title" className="panel__title">
              {t(PANEL_TITLE[panelStop]!)}
            </h2>
          </header>

          <div className="panel__body" key={panelStop}>
            {panelStop === "accounts" && (
              <AccountsStep steps={steps} running={setupRunning} failed={setupFailed ? steps[setupFailed].error : undefined} onOpen={openAccounts} />
            )}
            {panelStop === "write" && (
              <WriteStep
                draft={draft}
                onDraft={(d) => setDraftState({ amount: d.amount, days: d.days, memo: d.memo === t("write.defaultMemo") ? undefined : d.memo })}
                units={draftUnits}
                payerBalance={balances.payer}
                daySeconds={net.daySeconds}
                state={writing}
                onWrite={writeCheque}
              />
            )}
            {panelStop === "cancel" && (
              <CancelStep chequeId={cheque?.id} state={cancelling} refusal={session.refusal} stillOpen={stillOpen} onAttempt={attemptCancel} />
            )}
            {panelStop === "cash" && cheque && (
              <CashStep
                chequeId={cheque.id}
                face={BigInt(cheque.amount)}
                secondsLeft={dueLeft}
                daySeconds={net.daySeconds}
                quote={quote}
                quoteFailed={quoteFailed}
                steps={cashSteps}
                failed={cashFailed}
                paid={cashed ? (paidAmount ? BigInt(paidAmount) : null) : undefined}
                onCash={cashNow}
              />
            )}
            {panelStop === "clock" && cheque && (
              <ClockStep
                chequeId={cheque.id}
                face={BigInt(cheque.amount)}
                secondsLeft={dueLeft}
                termDays={cheque.days}
                daySeconds={net.daySeconds}
                state={settling}
                result={session.settled}
                onSettle={settle}
              />
            )}
            {panelStop === "saver" && (
              <SaverStep
                deposited={deposited}
                position={position}
                positionFailed={positionFailed}
                state={withdrawing}
                result={session.withdrawn}
                onWithdraw={withdraw}
              />
            )}
          </div>

          {panelStop === "cancel" && session.refusal && (
            <button type="button" className="upnext" onClick={() => update((s) => ({ ...s, atCash: true }))}>
              <span className="upnext__label">
                {t("step.next")} · {t("step.of", { n: STOPS.indexOf("cash") + 1, total: STOPS.length })}
              </span>
              <span className="upnext__title">{t("next.cash.title")}</span>
              <span className="upnext__text">{t("next.cash.lede")}</span>
              <span className="upnext__go">
                {t("cash.go")}
                <Arrow />
              </span>
            </button>
          )}
          {panelStop === "cash" && (cashed || cashFailed?.name === "TooCloseToDue") && (
            <button type="button" className="upnext" onClick={() => update((s) => ({ ...s, atClock: true }))}>
              <span className="upnext__label">
                {t("step.next")} · {t("step.of", { n: STOPS.indexOf("clock") + 1, total: STOPS.length })}
              </span>
              <span className="upnext__title">{t("next.clock.title")}</span>
              <span className="upnext__text">{t("next.clock.lede")}</span>
              <span className="upnext__go">
                {t("clock.go")}
                <Arrow />
              </span>
            </button>
          )}
          {panelStop === "clock" && settled && (
            <button type="button" className="upnext" onClick={() => update((s) => ({ ...s, atSaver: true }))}>
              <span className="upnext__label">
                {t("step.next")} · {t("step.of", { n: STOPS.indexOf("saver") + 1, total: STOPS.length })}
              </span>
              <span className="upnext__title">{t("next.saver.title")}</span>
              <span className="upnext__text">{t("next.saver.lede")}</span>
              <span className="upnext__go">
                {t("saver.go")}
                <Arrow />
              </span>
            </button>
          )}
          {panelStop === "saver" && (withdrawn || deposited === undefined) && (
            <div className="upnext">
              <span className="upnext__label">
                {t("step.next")} · {t("step.of", { n: STOPS.indexOf("guardian") + 1, total: STOPS.length })}
              </span>
              <p className="upnext__title">{t("next.guardian.title")}</p>
              <p className="upnext__text">{t("next.guardian.lede")}</p>
              <span className="upnext__badge">{t("next.soon")}</span>
            </div>
          )}

          <div className="panel__foot">
            <div className="latest">
              <span className="latest__head">{mine.length ? t("receipts.yours") : t("receipts.deploys")}</span>
              <ol className="latest__list">
                {(mine.length ? mine : deploys).slice(0, 3).map((r) => (
                  <li key={r.hash} className="latest__row">
                    <span className="latest__text">{r.text}</span>
                    <TxLink hash={r.hash} />
                  </li>
                ))}
              </ol>
            </div>
            <button type="button" className="btn btn--ghost" onClick={() => setDrawer(true)}>
              <svg viewBox="0 0 20 20" aria-hidden="true" className="btn__icon">
                <path d="M5 2.5h10v15l-2.5-1.6L10 17.5l-2.5-1.6L5 17.5z" />
                <path d="M7.5 7h5M7.5 10h5" />
              </svg>
              {t("receipts.button")}
              <span className="count mono">{mine.length + deploys.length}</span>
            </button>
          </div>
        </section>

        <footer className="ticker">
          <dl className="ticker__stats" aria-live="polite">
            <div>
              <dt>{t("stats.stash")}</dt>
              <dd className="mono">
                {figures.tapStash !== undefined ? money(figures.tapStash) : t("stats.reading")} <span>USDC</span>
              </dd>
            </div>
            <div>
              <dt>{t("stats.pool")}</dt>
              <dd className="mono">
                {figures.poolValue !== undefined ? money(figures.poolValue) : t("stats.reading")} <span>USDC</span>
              </dd>
            </div>
            <div>
              <dt>{t("stats.ledger")}</dt>
              <dd className="mono">{synced ? utc(now) : t("stats.syncing")}</dd>
            </div>
          </dl>
          {figures.error && <p className="note note--warn">{t("stats.rpc")}</p>}
          <p className="ticker__keys">
            {t("foot.keys")}{" "}
            {session.secrets && (
              <button type="button" className="link" onClick={startOver}>
                {t("foot.restart")}
              </button>
            )}
          </p>
        </footer>
      </main>

      <footer className="foot">
        <p className="foot__contracts">
          {t("foot.contracts")}: cheque <a href={`${net.explorer}/contract/${net.contracts.cheque}`}>{net.contracts.cheque.slice(0, 6)}…</a> · pool{" "}
          <a href={`${net.explorer}/contract/${net.contracts.pool}`}>{net.contracts.pool.slice(0, 6)}…</a> · tap{" "}
          <a href={`${net.explorer}/contract/${net.contracts.tap}`}>{net.contracts.tap.slice(0, 6)}…</a>
        </p>
      </footer>

      <Toasts items={toasts} onDismiss={dismiss} />
      <ReceiptsDrawer open={drawer} onClose={() => setDrawer(false)} mine={mine} deploys={deploys} />
    </div>
  );
}
