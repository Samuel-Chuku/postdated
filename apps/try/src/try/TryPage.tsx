// /try: a judge with no wallet plays all three sides of one cheque, on testnet, in about three minutes.
import { useEffect, useState, type ReactNode } from "react";
import { SETUP_STEPS, CASH_STEPS } from "@postdated/sdk";
import { AccountStrip } from "../ui/AccountStrip.tsx";
import { Breakdown } from "../ui/Breakdown.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque, type ChequeState } from "../ui/Cheque.tsx";
import { DemoClock } from "../ui/DemoClock.tsx";
import { Id } from "../ui/Id.tsx";
import { Ledger, type LedgerRow } from "../ui/Ledger.tsx";
import { MaturityRail } from "../ui/MaturityRail.tsx";
import { Notice } from "../ui/Notice.tsx";
import { Script, type ScriptStep } from "../ui/Script.tsx";
import { VenuePanel } from "../ui/VenuePanel.tsx";
import { venueState } from "@postdated/sdk";
import { Footer, Header, LanguagePicker } from "../ui/Shell.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { LANGS, useI18n, type Key } from "../i18n/index.tsx";
import { deployments, net } from "../lib/net.ts";
import { CHEQUE_AMOUNT, CHEQUE_DAYS, STEP_IDS, useTry, type Run, type StepId } from "./useTry.ts";

/** An SDK message as a sentence: capital first, full stop last. */
const sentence = (m?: string) => (m ? `${m.charAt(0).toUpperCase()}${m.slice(1)}${/[.!?]$/.test(m) ? "" : "."}` : "");

const REPO = "https://github.com/Samuel-Chuku/postdated";
const CANCEL_TEST = `${REPO}/blob/main/tests/acceptance/tests/cheque.rs#L68`;
const ON_ICE_TEST = `${REPO}/blob/main/tests/acceptance/tests/pool.rs#L147`;

export function TryPage() {
  const { t, lang, setLang, duration } = useI18n();
  const ui = useUiText();
  const memo = t("cheque.defaultMemo");
  const s = useTry(memo);
  const { session, current, day, dueDay } = s;
  const cheque = session.cheque;
  const fig = (units: bigint) => formatUsdc(units, ui.group, ui.decimal);
  const [scriptOpen, setScriptOpen] = useState(false);
  useEffect(() => {
    document.title = t("meta.title");
  }, [t]);
  const [confirming, setConfirming] = useState(false);
  const finished = !!session.guardian?.refusal;
  // Ticks the 30-second wait and the auto-restore countdown once a second while step 8 is on screen.
  const [clockMs, setClockMs] = useState(() => Date.now());
  useEffect(() => {
    if (current !== "guardian") return;
    const timer = setInterval(() => setClockMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [current]);
  const waitLeft = s.waitUntil ? Math.max(0, Math.ceil((s.waitUntil - clockMs) / 1000)) : 0;

  const names = { payer: t("names.payer"), receiver: t("names.receiver"), saver: t("names.saver"), pool: t("names.pool") };
  const addresses = s.demo
    ? { payer: s.demo.address("payer"), receiver: s.opened ? s.demo.address("receiver") : undefined, saver: s.opened ? s.demo.address("saver") : undefined }
    : {};

  // ---- the cheque, and the rule for its look --------------------------------------------------
  const chequeState: ChequeState = !cheque ? (s.writing.state === "running" ? "pending" : "draft") : s.settled ? "paid" : s.cashed ? "held" : "locked";
  const soldFor = session.cash?.cash?.amount ? BigInt(session.cash.cash.amount) : undefined;
  const showQuote = current === "cash" && !s.cashed;
  const clockText = t("shell.clock", { s: net.daySeconds });
  const dayText = day !== undefined ? t("shell.day", { n: day }) : undefined;

  // ---- each step's body when it is current ------------------------------------------------------
  const failed = (run: Run | undefined, retry: () => void) =>
    run?.state === "failed" ? (
      <Notice kind="failed" title={t("notice.failed")} action={<Button kind="quiet" onClick={retry}>{t("notice.retry")}</Button>}>
        {t("notice.failedBody", { what: run.network ? t("notice.network") : sentence(run.error) })}
      </Notice>
    ) : null;

  const lines = (items: { label: string; run: Run }[]) => (
    <ol className="try__lines">
      {items.map((x) => (
        <li key={x.label} className={`try__line try__line--${x.run.state}`}>
          <span>
            {x.label}
            {x.run.state === "running" ? "…" : ""}
          </span>
          {x.run.state === "done" && x.run.hash ? <Id value={x.run.hash} kind="tx" copy={false} /> : null}
        </li>
      ))}
    </ol>
  );

  const tap = (key: "claim-payer" | "claim-saver") => {
    const a = session.progress[key]?.amount;
    return a ? fig(BigInt(a)) : t("setup.tapAmount");
  };

  const bodies: Record<StepId, () => ReactNode> = {
    accounts: () => (
      <>
        <p>{t("steps.accounts.text")}</p>
        <Button busy={s.setupRunning} busyLabel={t("steps.accounts.busy")} onClick={s.actions.openAccounts}>
          {t("steps.accounts.cta")}
        </Button>
        {(s.setupRunning || s.setupFailed) &&
          lines(
            SETUP_STEPS.map((k) => ({
              label:
                k === "fund" ? t("setup.fund") : k === "open" ? t("setup.open") : k === "claim-payer" ? t("setup.claimPayer", { amount: tap(k) }) : t("setup.claimSaver", { amount: tap(k) }),
              run: s.setup[k],
            })),
          )}
        {failed(s.setupFailed, s.actions.openAccounts)}
      </>
    ),
    write: () => (
      <>
        <p>{t("steps.write.text", { amount: fig(CHEQUE_AMOUNT), days: CHEQUE_DAYS })}</p>
        <Button busy={s.writing.state === "running"} busyLabel={t("steps.write.busy")} onClick={s.actions.writeCheque}>
          {t("steps.write.cta")}
        </Button>
        {failed(s.writing, s.actions.writeCheque)}
      </>
    ),
    cancel: () => (
      <>
        <p>{t("steps.cancel.text")}</p>
        <Button busy={s.cancelling.state === "running"} busyLabel={t("steps.cancel.busy")} onClick={s.actions.tryCancel}>
          {t("steps.cancel.cta")}
        </Button>
        {failed(s.cancelling, s.actions.tryCancel)}
      </>
    ),
    cash: () => {
      const tooClose = s.cashFailed?.errorName === "TooCloseToDue";
      return (
        <>
          <p>{t("steps.cash.text", { due: dueDay })}</p>
          <Button busy={s.cashRunning} busyLabel={t("steps.cash.busy")} onClick={s.actions.cashNow} disabled={tooClose} reason={tooClose ? t("notice.tooClose") : undefined}>
            {t("steps.cash.cta")}
          </Button>
          {(s.cashRunning || (s.cashFailed && !tooClose)) &&
            lines(
              CASH_STEPS.map((k) => ({
                label: k === "deposit" ? t("cashing.deposit", { amount: session.cash?.deposit?.amount ? fig(BigInt(session.cash.deposit.amount)) : tap("claim-saver") }) : t("cashing.cash", { id: cheque?.id ?? "" }),
                run: s.cashing[k],
              })),
            )}
          {tooClose ? <Button kind="quiet" onClick={s.actions.skipCash}>{t("steps.cash.skip")}</Button> : failed(s.cashFailed, s.actions.cashNow)}
        </>
      );
    },
    clock: () => (
      <>
        <p>{t("steps.clock.text", { days: dueDay, real: duration(dueDay * net.daySeconds), face: cheque ? fig(BigInt(cheque.amount)) : "" })}</p>
        <Button busy={s.clockRunning} busyLabel={t("steps.clock.busy")} onClick={s.actions.runClock}>
          {t("steps.clock.cta")}
        </Button>
      </>
    ),
    settle: () => (
      <>
        <p>{t("steps.settle.text")}</p>
        <Button busy={s.settling.state === "running"} busyLabel={t("steps.settle.busy")} onClick={s.actions.settle} disabled={!s.isDue} reason={t("steps.settle.wait", { due: dueDay, day: day ?? 0 })}>
          {t("steps.settle.cta")}
        </Button>
        {s.settling.state === "failed" && s.settling.errorName === "NotDue" ? (
          <Notice kind="failed" title={t("notice.failed")} action={<Button kind="quiet" onClick={s.actions.settle}>{t("notice.retry")}</Button>}>
            {t("notice.notYet")}
          </Notice>
        ) : (
          failed(s.settling, s.actions.settle)
        )}
      </>
    ),
    saver: () => (
      <>
        <p>{t("steps.saver.text")}</p>
        <Button busy={s.withdrawing.state === "running"} busyLabel={t("steps.saver.busy")} onClick={s.actions.withdraw}>
          {t("steps.saver.cta")}
        </Button>
        {failed(s.withdrawing, s.actions.withdraw)}
      </>
    ),
    guardian: () =>
      finished ? (
        <>
          <p>{t("try.finished")}</p>
          <Button kind="secondary" href={REPO}>
            {t("try.readContracts")}
          </Button>
        </>
      ) : (
        <>
          {s.deposited === undefined && !session.guardian && <p>{t("steps.saver.none")}</p>}
          <p>{session.guardian ? t("steps.guardian.waiting") : t("steps.guardian.text")}</p>
          {!session.guardian && (
            <Button
              busy={s.icing.state === "running"}
              busyLabel={t("steps.guardian.busy")}
              onClick={s.actions.putOnIce}
              disabled={waitLeft > 0}
              reason={t("steps.guardian.limited", { s: waitLeft })}
            >
              {t("steps.guardian.cta")}
            </Button>
          )}
          {s.icing.state === "failed" && (
            <Notice kind="failed" title={t("notice.failed")} action={<Button kind="quiet" onClick={s.actions.putOnIce}>{t("notice.retry")}</Button>}>
              {t("steps.guardian.offline")}
            </Notice>
          )}
        </>
      ),
  };

  // ---- the script ------------------------------------------------------------------------------
  const lastSetupHash = [...SETUP_STEPS].reverse().map((k) => session.progress[k]?.hash).find(Boolean);
  const proofs: Partial<Record<StepId, ReactNode>> = {
    accounts: lastSetupHash ? <Id value={lastSetupHash} kind="tx" copy={false} /> : undefined,
    write: cheque?.hash ? <Id value={cheque.hash} kind="tx" copy={false} /> : undefined,
    cancel: (
      <a href={CANCEL_TEST} target="_blank" rel="noreferrer">
        {t("try.refusedLink")} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
      </a>
    ),
    cash: session.cash?.cash?.hash ? <Id value={session.cash.cash.hash} kind="tx" copy={false} /> : undefined,
    settle: session.settled?.hash ? <Id value={session.settled.hash} kind="tx" copy={false} /> : undefined,
    saver: session.withdrawn?.hash ? <Id value={session.withdrawn.hash} kind="tx" copy={false} /> : undefined,
    guardian: session.guardian?.unparkTx ? <Id value={session.guardian.unparkTx} kind="tx" copy={false} /> : undefined,
  };
  const at = STEP_IDS.indexOf(current);
  const steps: ScriptStep[] = STEP_IDS.map((id, i) => ({
    id,
    title: t(`steps.${id}.title` as Key),
    state: i < at ? "done" : i === at ? "current" : "next",
    proof: proofs[id],
    body: i === at ? bodies[id]() : undefined,
  }));

  const startOver = confirming ? (
    <p className="try__confirm">
      {t("try.confirmStartOver")}{" "}
      <Button
        kind="quiet"
        onClick={() => {
          setConfirming(false);
          s.actions.startOver();
        }}
      >
        {t("try.startOver")}
      </Button>{" "}
      <Button kind="quiet" onClick={() => setConfirming(false)}>
        {t("try.keepGoing")}
      </Button>
    </p>
  ) : session.secrets ? (
    <Button kind="quiet" onClick={() => setConfirming(true)}>
      {t("try.startOver")}
    </Button>
  ) : null;

  // ---- the ledger ---------------------------------------------------------------------------------
  const rows: (LedgerRow & { at: number })[] = (session.receipts ?? []).map((r, i) => {
    const amt = r.amount ? BigInt(r.amount) : undefined;
    const base = { key: `${r.kind}-${i}`, at: r.at, day: s.dayAt(r.at), tx: r.hash || undefined };
    switch (r.kind) {
      case "fund":
        return { ...base, who: names.payer, action: t("ledger.actions.fund") };
      case "open":
        return { ...base, who: names.payer, action: t("ledger.actions.open") };
      case "claim-payer":
        return { ...base, who: names.payer, action: t("ledger.actions.claim"), units: amt };
      case "claim-saver":
        return { ...base, who: names.saver, action: t("ledger.actions.claim"), units: amt };
      case "write":
        return { ...base, who: names.payer, action: t("ledger.actions.write", { id: r.id ?? "" }), units: amt !== undefined ? -amt : undefined };
      case "deposit":
        return { ...base, who: names.saver, action: t("ledger.actions.deposit"), units: amt !== undefined ? -amt : undefined };
      case "cash":
        return { ...base, who: names.receiver, action: t("ledger.actions.cash", { id: r.id ?? "" }), units: amt };
      case "settle":
        return { ...base, who: session.settled?.holder === "receiver" ? names.receiver : names.pool, action: t("ledger.actions.settle", { id: r.id ?? "" }), units: amt };
      case "withdraw":
        return { ...base, who: names.saver, action: t("ledger.actions.withdraw"), units: amt };
      case "ice":
        return { ...base, who: t("names.admin"), action: t("ledger.actions.ice") };
      case "unpark":
        return { ...base, who: t("names.guardian"), action: t("ledger.actions.unpark", { amount: amt !== undefined ? fig(amt) : "" }) };
    }
  });
  if (session.guardian?.refusal) {
    const r = session.guardian.refusal;
    rows.push({ key: "refused-park", at: r.at, day: s.dayAt(r.at), who: t("names.guardian"), action: t("ledger.actions.refusedPark"), refused: true });
  }
  if (session.refusal) rows.push({ key: "refused", at: session.refusal.at, day: s.dayAt(session.refusal.at), who: names.payer, action: t("ledger.actions.refused"), refused: true });
  rows.sort((a, b) => b.at - a.at);

  // ---- notices under the cheque -------------------------------------------------------------------
  const pendingOnCheque = s.writing.state === "running" || s.cancelling.state === "running" || s.settling.state === "running";
  const showRefusal = !!session.refusal && current === "cash" && !s.cashRunning && !s.cashed;

  // ---- the region for the current step ---------------------------------------------------------------
  let region: ReactNode = null;
  if (showQuote && cheque) {
    const q = s.quote?.q;
    region = q ? (
      <Breakdown
        label={t("quote.label")}
        corner={t("quote.quoted", { day: s.quote!.day })}
        rows={[
          { label: t("quote.face", { day: dueDay }), units: q.face },
          {
            label: t("quote.discount", { days: dueDay - s.quote!.day, rate: s.rateBps !== undefined ? `${(s.rateBps / 100).toFixed(2).replace(".", ui.decimal)}%` : "…" }),
            units: -(q.face - q.price),
          },
        ]}
        total={{ label: t("quote.receive"), units: q.price }}
        note={t("quote.note", { keep: fig(q.face - q.price - q.fee), fee: fig(q.fee) })}
      />
    ) : s.quoteFailed ? (
      <Notice kind="info">{t("quote.failed")}</Notice>
    ) : (
      <p className="try__reading">{t("quote.reading", { id: cheque.id })}</p>
    );
  } else if (current === "saver" && s.deposited !== undefined) {
    const p = s.position;
    region = p ? (
      <Breakdown
        label={t("position.label")}
        rows={[
          { label: t("position.deposited"), units: s.deposited },
          { label: t("position.value"), units: p.value },
        ]}
        total={{ label: t("position.gain"), units: p.value - s.deposited }}
      />
    ) : (
      <p className="try__reading">{t("position.reading")}</p>
    );
  }
  if (current === "guardian") {
    const v = s.venue;
    const ago = (at: number) => {
      const secs = Math.max(0, Math.round(clockMs / 1000 - at));
      return secs < 90 ? t("venue.secondsAgo", { n: secs }) : secs < 5400 ? t("venue.minutesAgo", { n: Math.round(secs / 60) }) : t("venue.hoursAgo", { n: Math.round(secs / 3600) });
    };
    const state = v ? venueState(v.status) : undefined;
    const restoreLeft = s.restoreAt ? Math.max(0, Math.ceil((s.restoreAt - clockMs) / 1000)) : 0;
    region = (
      <>
        <VenuePanel
          title={t("venue.title")}
          intro={t("venue.intro")}
          name={net.venueKind === "mock" ? t("venue.mock") : t("venue.blend")}
          id={net.contracts.venue}
          state={state}
          statusWord={state ? t(`venue.${state}` as Key) : undefined}
          parkedLabel={t("venue.parked")}
          parked={v?.parked}
          logTitle={t("venue.log")}
          log={v?.moves.map((m) => ({
            key: m.tx,
            text: `${ago(m.at)} · ${t(m.kind === "park" ? "venue.park" : m.byGuardian ? "venue.unpark" : "venue.unparkAnyone", { amount: fig(m.amount) })}`,
            tx: m.tx,
          }))}
          empty={t("venue.empty")}
          reading={s.venueFailed && !v ? t("venue.failed") : t("venue.reading")}
          control={
            state && state !== "active" && session.guardian ? (
              <>
                <Button
                  kind="secondary"
                  busy={s.activating.state === "running"}
                  busyLabel={t("steps.guardian.againBusy")}
                  onClick={s.actions.makeActive}
                  disabled={waitLeft > 0}
                  reason={t("steps.guardian.limited", { s: waitLeft })}
                >
                  {t("steps.guardian.again")}
                </Button>
                {restoreLeft > 0 && <p className="try__confirm">{t("steps.guardian.restores", { time: duration(restoreLeft) })}</p>}
              </>
            ) : undefined
          }
        />
        {finished && (
          <Notice
            kind="refused"
            title={t("notice.refused")}
            foot={
              <>
                error 8 · {session.guardian?.refusal?.name ?? "VenueNotActive"} ·{" "}
                <a href={ON_ICE_TEST} target="_blank" rel="noreferrer">
                  test parking_in_a_venue_that_is_on_ice_is_refused <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
                </a>
              </>
            }
          >
            {t("notice.parkRefused")}
          </Notice>
        )}
      </>
    );
  }
  const regionPending = (s.cashRunning || s.withdrawing.state === "running" || s.icing.state === "running" || s.activating.state === "running") && <Notice kind="pending" title={t("notice.pending")} />;

  const currentStep = steps[at]!;
  const contracts = [
    { name: t("shell.names.cheque"), id: net.contracts.cheque },
    { name: t("shell.names.pool"), id: net.contracts.pool },
    { name: t("shell.names.tap"), id: net.contracts.tap },
    ...((deployments.contracts as Record<string, { id: string; kind?: string }>).venue
      ? [{ name: t("shell.names.venue"), id: (deployments.contracts as Record<string, { id: string; kind?: string }>).venue!.id, note: (deployments.contracts as Record<string, { kind?: string }>).venue!.kind === "mock" ? t("shell.mock") : undefined }]
      : []),
  ];

  return (
    <div className="try">
      <Header
        home={t("shell.home")}
        clock={<DemoClock label={clockText} dayText={dayText} />}
        language={<LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />}
      />

      <main className="try__main">
        <div className="try__head">
          <h1 className="try__title">{t("try.title")}</h1>
          <p className="try__lede">{t("try.lede")}</p>
          <div className="try__phone-clock">
            <DemoClock label={clockText} dayText={dayText} />
          </div>
        </div>

        <div className="try__cols">
          <aside className={`try__script${scriptOpen ? " is-open" : ""}`}>
            <button type="button" className="pd-btn pd-btn--quiet try__script-toggle" aria-expanded={scriptOpen} onClick={() => setScriptOpen((o) => !o)}>
              {scriptOpen ? t("try.hideSteps") : t("try.stepsToggle", { n: at + 1, total: STEP_IDS.length })}
            </button>
            <Script label={t("try.script")} steps={steps} foot={startOver} />
          </aside>

          <div className="try__stage">
            <div className="try__accounts">
              <AccountStrip
                label={t("strip.label")}
                changedLabel={t("strip.changed")}
                cells={(["payer", "receiver", "saver"] as const).map((r) => ({
                  role: t(`roles.${r}`),
                  name: names[r],
                  address: addresses[r],
                  units: s.balances[r],
                  changed: s.changed.has(r),
                  empty: addresses[r] ? t("strip.reading") : t("strip.none"),
                }))}
              />
            </div>

            <div className="try__cheque">
              <Cheque
                state={chequeState}
                number={cheque?.id}
                payee={names.receiver}
                payer={names.payer}
                payerId={addresses.payer}
                amount={cheque ? BigInt(cheque.amount) : CHEQUE_AMOUNT}
                memo={cheque?.memo ?? memo}
                dueDay={dueDay}
                contractId={net.contracts.cheque}
                writeTx={cheque?.hash}
                closeTx={session.settled?.hash || undefined}
                soldFor={soldFor}
              />
              {cheque && (chequeState === "locked" || chequeState === "held" || chequeState === "paid") && (
                <MaturityRail
                  day={day ?? 0}
                  term={dueDay}
                  value={showQuote ? undefined : s.quote?.q.price}
                  label={t("rail.label")}
                  todayLabel={t("rail.today", { day: day ?? 0 })}
                  worthLabel={t("rail.worth", { amount: "{amount}" })}
                  startLabel={t("shell.day", { n: 0 })}
                  dueLabel={t("rail.face", { n: dueDay })}
                  paidLine={s.settled ? t("rail.paid", { day: dueDay, who: session.settled?.holder === "receiver" ? names.receiver : names.pool }) : undefined}
                />
              )}
              {pendingOnCheque && <Notice kind="pending" title={t("notice.pending")} />}
              {showRefusal && (
                <Notice
                  kind="refused"
                  title={t("notice.refused")}
                  foot={
                    <>
                      error 5 · {session.refusal?.name ?? "NotHolder"} ·{" "}
                      <a href={CANCEL_TEST} target="_blank" rel="noreferrer">
                        test payer_cannot_cancel_a_cheque <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
                      </a>
                    </>
                  }
                >
                  {t("notice.cancelRefused", { amount: fig(BigInt(cheque!.amount)) })}
                </Notice>
              )}
            </div>

            {(region || regionPending) && (
              <div className="try__region">
                {region}
                {regionPending}
              </div>
            )}

            <div className="try__ledger">
              <Ledger
                rows={rows}
                labels={{
                  title: t("ledger.title"),
                  day: t("ledger.day"),
                  who: t("ledger.who"),
                  action: t("ledger.action"),
                  amount: t("ledger.amount"),
                  tx: t("ledger.tx"),
                  empty: t("ledger.empty"),
                  simulated: t("ledger.simulated"),
                  earlier: t("ledger.known"),
                  showAll: (n) => t("ledger.showAll", { n }),
                  showFewer: t("ledger.showFewer"),
                }}
              />
            </div>
          </div>
        </div>
      </main>

      <Footer
        github={REPO}
        contracts={contracts}
        labels={{
          testnet: t("shell.testnet"),
          github: t("shell.github"),
          contracts: t("shell.contracts"),
          theme: t("shell.theme"),
          system: t("shell.system"),
          light: t("shell.light"),
          dark: t("shell.dark"),
        }}
      />

      {/* Phone: the current step's button stays in reach. A disabled one stays in the step, with its reason. */}
      {!(current === "guardian" && (finished || !!session.guardian)) && !(current === "settle" && !s.isDue) && (
        <div className="try__bar">
          <span className="try__bar-title">
            {at + 1}. {currentStep.title}
          </span>
          <PinnedAction id={current} s={s} t={t} />
        </div>
      )}
    </div>
  );
}

/** The current step's primary button again, pinned to the bottom of a phone screen. */
function PinnedAction({ id, s, t }: { id: StepId; s: ReturnType<typeof useTry>; t: (k: Key, v?: Record<string, string | number>) => string }) {
  const a = s.actions;
  switch (id) {
    case "accounts":
      return <Button busy={s.setupRunning} busyLabel={t("steps.accounts.busy")} onClick={a.openAccounts}>{t("steps.accounts.cta")}</Button>;
    case "write":
      return <Button busy={s.writing.state === "running"} busyLabel={t("steps.write.busy")} onClick={a.writeCheque}>{t("steps.write.cta")}</Button>;
    case "cancel":
      return <Button busy={s.cancelling.state === "running"} busyLabel={t("steps.cancel.busy")} onClick={a.tryCancel}>{t("steps.cancel.cta")}</Button>;
    case "cash":
      return s.cashFailed?.errorName === "TooCloseToDue" ? (
        <Button onClick={a.skipCash}>{t("steps.cash.skip")}</Button>
      ) : (
        <Button busy={s.cashRunning} busyLabel={t("steps.cash.busy")} onClick={a.cashNow}>{t("steps.cash.cta")}</Button>
      );
    case "clock":
      return <Button busy={s.clockRunning} busyLabel={t("steps.clock.busy")} onClick={a.runClock}>{t("steps.clock.cta")}</Button>;
    case "settle":
      return <Button busy={s.settling.state === "running"} busyLabel={t("steps.settle.busy")} onClick={a.settle}>{t("steps.settle.cta")}</Button>;
    case "saver":
      return <Button busy={s.withdrawing.state === "running"} busyLabel={t("steps.saver.busy")} onClick={a.withdraw}>{t("steps.saver.cta")}</Button>;
    case "guardian":
      return <Button busy={s.icing.state === "running"} busyLabel={t("steps.guardian.busy")} onClick={a.putOnIce}>{t("steps.guardian.cta")}</Button>;
  }
}
