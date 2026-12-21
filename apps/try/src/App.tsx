import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DemoAccounts,
  PostdatedError,
  ROLES,
  SETUP_STEPS,
  Status,
  formatUsdc,
  newDemoSecrets,
  toPostdatedError,
  txUrl,
  usdc,
  type Role,
  type SetupEvent,
  type SetupStep,
} from "@postdated/sdk";
import { Cheque } from "./components/Cheque.tsx";
import { Chapter, type ChapterState } from "./components/Chapter.tsx";
import { Masthead } from "./components/Masthead.tsx";
import { Receipts, type Receipt } from "./components/Receipts.tsx";
import { Accounts } from "./components/Accounts.tsx";
import { WriteForm, type Draft } from "./components/WriteForm.tsx";
import { CancelAttempt } from "./components/CancelAttempt.tsx";
import { Upcoming } from "./components/Upcoming.tsx";
import { useChainNow, useLiveFigures } from "./lib/hooks.ts";
import { demoDays, realDuration, utcTime } from "./lib/format.ts";
import { deployments, net, pd } from "./lib/net.ts";
import { clearSession, loadSession, saveSession, type Session } from "./lib/session.ts";

export type StepState = { state: "idle" | "running" | "done" | "failed"; hash?: string; error?: string };

const STEP_RECEIPT: Record<SetupStep, string> = {
  fund: "Friendbot funded the payer with test XLM",
  open: "Payer opened the receiver and saver; all three trust USDC",
  "claim-payer": "Payer took 2,500 test USDC from the tap",
  "claim-saver": "Saver took 2,500 test USDC from the tap",
};

const DEFAULT_DRAFT: Draft = { amount: "2,000", days: 30, memo: "Invoice 0412 · brand refresh" };

export function App() {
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

  // ---- live reads ----------------------------------------------------------
  const [balances, setBalances] = useState<Partial<Record<Role, bigint>>>({});
  const [balanceTick, setBalanceTick] = useState(0);
  const refreshBalances = useCallback(() => setBalanceTick((t) => t + 1), []);
  useEffect(() => {
    if (!demo) return;
    let live = true;
    Promise.allSettled(ROLES.map((r) => pd.usdcBalance(demo.address(r)))).then((rs) => {
      if (!live) return;
      setBalances(Object.fromEntries(rs.flatMap((r, i) => (r.status === "fulfilled" ? [[ROLES[i], r.value]] : []))));
    });
    return () => {
      live = false;
    };
  }, [demo, balanceTick]);
  const figures = useLiveFigures(balanceTick);

  // ---- chapter 1: accounts ---------------------------------------------------
  const [steps, setSteps] = useState<Record<SetupStep, StepState>>(() =>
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
        update((s) => ({
          ...s,
          secrets,
          progress: { ...s.progress, [e.step]: { hash: e.hash ?? "", amount: e.amount?.toString() } },
          receipts: e.hash ? [...(s.receipts ?? []), { label: STEP_RECEIPT[e.step], hash: e.hash, at: Date.now() }] : s.receipts,
        }));
        refreshBalances();
      }
    };
    try {
      await accounts.setup(onEvent, loadSession().progress);
    } catch {
      /* reported through onEvent */
    }
  }, [session.secrets, update, refreshBalances]);

  // ---- chapter 2: write ----------------------------------------------------
  const [draft, setDraft] = useState<Draft>(DEFAULT_DRAFT);
  const [writing, setWriting] = useState<StepState>({ state: session.cheque ? "done" : "idle" });
  const draftUnits = useMemo(() => {
    try {
      return usdc(draft.amount);
    } catch {
      return undefined;
    }
  }, [draft.amount]);

  const writeCheque = useCallback(async () => {
    if (!demo || !draftUnits) return;
    setWriting({ state: "running" });
    try {
      const due = await pd.dueIn(draft.days);
      const memo = draft.memo.trim();
      const r = await pd.write(demo.keys.payer, { to: demo.address("receiver"), amount: draftUnits, due, memo });
      update((s) => ({
        ...s,
        cheque: { id: r.value.toString(), amount: draftUnits.toString(), due: Number(due), days: draft.days, memo, hash: r.hash, writtenAt: Date.now() },
        receipts: [...(s.receipts ?? []), { label: `Payer wrote cheque No. ${r.value} and locked ${formatUsdc(draftUnits)} USDC`, hash: r.hash, at: Date.now() }],
      }));
      setWriting({ state: "done", hash: r.hash });
      refreshBalances();
    } catch (e) {
      setWriting({ state: "failed", error: toPostdatedError("cheque", e).message });
    }
  }, [demo, draft, draftUnits, update, refreshBalances]);

  // ---- chapter 3: the cancel attempt ----------------------------------------
  const [cancelling, setCancelling] = useState<StepState>({ state: session.refusal ? "done" : "idle" });
  const [stillOpen, setStillOpen] = useState<{ open: boolean; holderIsReceiver: boolean } | undefined>();
  const attemptCancel = useCallback(async () => {
    if (!demo || !session.cheque) return;
    setCancelling({ state: "running" });
    try {
      const id = BigInt(session.cheque.id);
      const refusal = await pd.releaseRefusal(demo.keys.payer, id);
      if (!refusal) throw new PostdatedError("The contract would have allowed the payer to cancel. That breaks the core rule; please report it.", "contract");
      const c = await pd.getCheque(id);
      setStillOpen({ open: c.status === Status.Open, holderIsReceiver: c.holder === demo.address("receiver") });
      update((s) => ({ ...s, refusal: { label: refusal.label ?? refusal.errorName ?? "refused", message: refusal.message, at: Date.now() } }));
      setCancelling({ state: "done" });
    } catch (e) {
      setCancelling({ state: "failed", error: toPostdatedError("cheque", e).message });
    }
  }, [demo, session.cheque, update]);

  useEffect(() => {
    // After a reload, re-read the cheque so the refusal panel states the live status.
    if (!demo || !session.cheque || !session.refusal || stillOpen) return;
    pd.getCheque(BigInt(session.cheque.id))
      .then((c) => setStillOpen({ open: c.status === Status.Open, holderIsReceiver: c.holder === demo.address("receiver") }))
      .catch(() => undefined);
  }, [demo, session.cheque, session.refusal, stillOpen]);

  const startOver = useCallback(() => {
    clearSession();
    setSession({ progress: {} });
    setSteps(Object.fromEntries(SETUP_STEPS.map((s) => [s, { state: "idle" }])) as Record<SetupStep, StepState>);
    setWriting({ state: "idle" });
    setCancelling({ state: "idle" });
    setStillOpen(undefined);
    setBalances({});
    setDraft(DEFAULT_DRAFT);
  }, []);

  // ---- the cheque on the stage -------------------------------------------------
  const cheque = session.cheque;
  const dueLeft = cheque ? cheque.due - now : undefined;
  const clockNote = `demo clock · 1 day = ${net.daySeconds} s`;
  const dueClock = cheque ? `due ${utcTime(cheque.due)} · ${clockNote}` : clockNote;

  const chapterState = (n: 1 | 2 | 3): ChapterState => {
    if (n === 1) return setupDone ? "done" : "active";
    if (n === 2) return cheque ? "done" : setupDone ? "active" : "locked";
    return session.refusal ? "done" : cheque ? "active" : "locked";
  };

  const receipts: Receipt[] = [
    ...(session.receipts ?? []).slice().reverse().map((r) => ({ ...r, url: txUrl(net, r.hash) })),
    ...(["cheque", "pool", "tap"] as const).flatMap((name) => {
      const c = deployments.contracts[name];
      return c.deploy_tx ? [{ label: `The ${name} contract was deployed`, hash: c.deploy_tx, url: txUrl(net, c.deploy_tx), deploy: true }] : [];
    }),
  ];

  return (
    <div className="page">
      <Masthead now={now} synced={synced} daySeconds={net.daySeconds} />

      <main className="layout">
        <section className="story" aria-label="Try Postdated">
          <header className="hero">
            <p className="eyebrow">Postdated · live on Stellar testnet</p>
            <h1 className="hero__title">A cheque that can't bounce.</h1>
            <p className="hero__lede">
              The payer locks the USDC on chain the moment they write the cheque. The receiver can wait for the due date or cash it
              early, in seconds. Try one with three throwaway accounts. No wallet, about three minutes.
            </p>
            <dl className="figures" aria-live="polite">
              <div>
                <dt>Tap stash</dt>
                <dd className="mono">{figures.tapStash ?? "reading…"} <span>USDC</span></dd>
              </div>
              <div>
                <dt>Pool value</dt>
                <dd className="mono">{figures.poolValue ?? "reading…"} <span>USDC</span></dd>
              </div>
              <div>
                <dt>Ledger time</dt>
                <dd className="mono">{synced ? utcTime(now) : "syncing…"}</dd>
              </div>
            </dl>
            {figures.error && <p className="note note--warn">{figures.error}</p>}
          </header>

          <Chapter n={1} title="Open three accounts" state={chapterState(1)} summary={setupDone ? "Three accounts, funded and holding test USDC." : undefined}>
            <Accounts
              demo={demo}
              balances={balances}
              steps={steps}
              running={setupRunning}
              failed={setupFailed ? steps[setupFailed].error : undefined}
              done={setupDone}
              onOpen={openAccounts}
            />
          </Chapter>

          <Chapter n={2} title="Write the cheque" state={chapterState(2)}>
            <WriteForm
              draft={draft}
              onDraft={setDraft}
              units={draftUnits}
              payerBalance={balances.payer}
              receiver={demo?.address("receiver")}
              daySeconds={net.daySeconds}
              state={writing}
              cheque={cheque}
              dueLeft={dueLeft}
              onWrite={writeCheque}
              disabled={chapterState(2) === "locked"}
            />
          </Chapter>

          <Chapter n={3} title="Try to cancel it" state={chapterState(3)}>
            <CancelAttempt
              chequeId={cheque?.id}
              state={cancelling}
              refusal={session.refusal}
              stillOpen={stillOpen}
              onAttempt={attemptCancel}
              disabled={chapterState(3) === "locked"}
            />
          </Chapter>

          <Upcoming from={4} daySeconds={net.daySeconds} venueKind={net.venueKind} />
        </section>

        <aside className="stage" aria-label="The cheque and its receipts">
          <div className="stage__sticky">
            <Cheque
              ink={cheque ? "ink" : "pencil"}
              number={cheque?.id}
              payee={demo?.address("receiver")}
              payer={demo?.address("payer")}
              amount={cheque ? BigInt(cheque.amount) : draftUnits}
              memo={cheque?.memo ?? draft.memo}
              dueDays={cheque?.days ?? draft.days}
              dueClock={dueClock}
              contractId={net.contracts.cheque}
              writtenHash={cheque?.hash}
              refused={session.refusal ? { label: session.refusal.label } : undefined}
            />
            <p className="stage__caption">
              {cheque ? (
                <>
                  Cheque No. {cheque.id} · {dueLeft !== undefined && dueLeft > 0 ? `due in ${demoDays(dueLeft, net.daySeconds)} (${realDuration(dueLeft)} real time)` : "due now"} ·{" "}
                  <span className="muted">{clockNote}</span>
                </>
              ) : setupDone ? (
                "Pencil until it's written. Change the form and the draft follows."
              ) : (
                "This cheque fills in as you go."
              )}
            </p>
            <Receipts items={receipts} />
          </div>
        </aside>
      </main>

      <footer className="foot">
        <p>
          Testnet only. The three accounts' keys live in this tab and are gone when you close it.{" "}
          {session.secrets && (
            <button type="button" className="link" onClick={startOver}>
              Start over with new accounts
            </button>
          )}
        </p>
        <p className="muted">
          Contracts: cheque <a href={`${net.explorer}/contract/${net.contracts.cheque}`}>{net.contracts.cheque.slice(0, 6)}…</a> · pool{" "}
          <a href={`${net.explorer}/contract/${net.contracts.pool}`}>{net.contracts.pool.slice(0, 6)}…</a> · tap{" "}
          <a href={`${net.explorer}/contract/${net.contracts.tap}`}>{net.contracts.tap.slice(0, 6)}…</a>
        </p>
      </footer>
    </div>
  );
}
