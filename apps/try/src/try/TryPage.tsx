// /try (S2 focused flow): a judge with no wallet plays all three sides of one cheque on testnet, in about
// three minutes. One column: the cheque, the current step's card, the accounts, the story so far.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { User, Users } from "lucide-react";
import { SETUP_STEPS, CASH_STEPS, usdc, venueState } from "@postdated/sdk";
import { AccountStrip } from "../ui/AccountStrip.tsx";
import { BankStatus } from "../ui/BankStatus.tsx";
import { Breakdown } from "../ui/Breakdown.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque, type ChequeState } from "../ui/Cheque.tsx";
import { DemoClock } from "../ui/DemoClock.tsx";
import { Ladder } from "../ui/Ladder.tsx";
import { MaturityRail } from "../ui/MaturityRail.tsx";
import { Notice } from "../ui/Notice.tsx";
import { PoolPanel } from "../ui/PoolPanel.tsx";
import { StoryLog, type StoryRow } from "../ui/StoryLog.tsx";
import { AgentPulse } from "../agent/AgentPulse.tsx";
import { VenuePanel } from "../ui/VenuePanel.tsx";
import { PageNav } from "../app/PageNav.tsx";
import sources from "../content/sources.json";
import { Footer, LanguagePicker, TryBar } from "../ui/Shell.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { LANGS, useI18n, type Key } from "../i18n/index.tsx";
import { net } from "../lib/net.ts";
import { STEP_IDS, useTry, type Run, type StepId } from "./useTry.ts";
import { ChequeBoard, RefusalFoot } from "./ChequeBoard.tsx";
import { REPO, storyFilter, storyRows } from "./story.ts";
import { TeamList } from "./TeamList.tsx";
import { Choice } from "../write/payer.tsx";
import "./try.css";

/** An SDK message as a sentence: capital first, full stop last. */
const sentence = (m?: string) => (m ? `${m.charAt(0).toUpperCase()}${m.slice(1)}${/[.!?]$/.test(m) ? "" : "."}` : "");

const ON_ICE_TEST = `${REPO}/blob/main/tests/acceptance/tests/pool.rs#L147`;
const OUT = <span className="pd-out" aria-hidden="true">{" ↗\uFE0E"}</span>;

export function TryPage() {
  const { t, lang, setLang, duration } = useI18n();
  const ui = useUiText();
  const memos = useMemo(() => [t("cheque.defaultMemo"), t("steps.write.many.memo2"), t("steps.write.many.memo3")], [t]);
  const s = useTry(memos);
  const draft = s.plan[0]!;
  const { session, current, day, dueDay } = s;
  const cheque = session.cheque;
  const fig = (units: bigint) => formatUsdc(units, ui.group, ui.decimal);
  useEffect(() => {
    document.title = t("meta.title");
  }, [t]);
  const [confirming, setConfirming] = useState(false);
  const finished = !!session.bank?.completed || !!session.bankSkipped;
  // Ticks the 30-second wait and the auto-restore countdown once a second while the guardian panel is on screen.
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
  const dayText = s.clockDay !== undefined ? t("shell.day", { n: s.clockDay }) : undefined;
  const at = STEP_IDS.indexOf(current);
  const total = STEP_IDS.length;
  const stepOf = t("try.stepOf", { n: at + 1, total });
  // The story's buttons wait while another cheque is being cashed or settled, so two payments never cross.
  const hold = { disabled: s.sideBusy, reason: t("board.wait") };

  const failed = (run: Run | undefined, retry: () => void, body?: ReactNode) =>
    run?.state === "failed" ? (
      <Notice kind="failed" title={t("notice.failed")} action={<Button kind="quiet" onClick={retry}>{t("notice.retry")}</Button>}>
        {body ?? t("notice.failedBody", { what: run.network ? t("notice.network") : sentence(run.error) })}
      </Notice>
    ) : null;

  const tap = (key: "claim-payer" | "claim-saver") => {
    const a = session.progress[key]?.amount;
    return a ? fig(BigInt(a)) : t("setup.tapAmount");
  };

  // ---- the refusal of step 4, shown in the card after it until the clock starts ------------------
  const cancelRefusal = session.refusal && (current === "clock" ? !session.atClock : current === "settle" && session.refusal.name !== "NotHolder") && (
    <Notice
      kind="refused"
      title={t("notice.refused")}
      foot={<RefusalFoot code={session.refusal.code} name={session.refusal.name} />}
    >
      {session.refusal.name === "PastDue" ? t("board.no.late") : session.refusal.name === "NotOpen" ? t("board.no.paid") : s.cashed
        ? t("notice.cancelRefusedPool", { amount: cheque ? fig(BigInt(cheque.amount)) : "", due: dueDay })
        : t("notice.cancelRefused", { amount: cheque ? fig(BigInt(cheque.amount)) : "" })}
    </Notice>
  );

  // ---- the pool panel, from the clock on ------------------------------------------------------------
  const v = s.venue;
  const held = !!cheque && s.cashed && !s.settled;
  const ladder = s.board.length
    ? s.board.filter((c) => c.sold && (c.state === "open" || c.state === "due")).map((c) => ({ id: c.id, dueIn: c.days - c.day, amount: c.amount }))
    : held
      ? [{ id: cheque!.id, dueIn: Math.max(0, dueDay - (day ?? 0)), amount: BigInt(cheque!.amount) }]
      : [];
  const poolPanel = (
    <PoolPanel
      title={t("pool.title")}
      rate={s.rateBps !== undefined ? t("pool.rate", { rate: `${(s.rateBps / 100).toFixed(2).replace(".", ui.decimal)}%` }) : undefined}
      reading={s.venueFailed && !v ? "—" : t("pool.reading")}
      stats={[
        { label: t("pool.cash"), units: v?.cash, help: t("pool.cashHelp") },
        { label: t("pool.inCheques"), units: v ? v.value - v.cash - v.parked : undefined, help: t("pool.inChequesHelp"), locked: !!v && v.held > 0 && v.held === ladder.length },
        { label: t(net.venueKind === "mock" ? "pool.parkedInMock" : "pool.parked"), units: v?.parked, help: net.venueKind === "mock" ? t("pool.parkedMock") : t("pool.parkedHelp") },
      ]}
    >
      {s.venueFailed && !v && <Notice kind="info">{t("pool.failed")}</Notice>}
      <Ladder
        items={ladder}
        empty={t("pool.ladderEmpty")}
        todayLabel={t("pool.today")}
        dayLabel={(n) => t("shell.day", { n })}
        itemLabel={(i, amount) => t("pool.ladderItem", { no: i.id.padStart(4, "0"), amount, days: Math.round(i.dueIn) })}
      />
    </PoolPanel>
  );

  // ---- the guardian panel, step 8 --------------------------------------------------------------------
  const ago = (when: number) => {
    const secs = Math.max(0, Math.round(clockMs / 1000 - when));
    return secs < 90 ? t("venue.secondsAgo", { n: secs }) : secs < 5400 ? t("venue.minutesAgo", { n: Math.round(secs / 60) }) : t("venue.hoursAgo", { n: Math.round(secs / 3600) });
  };
  const vState = v ? venueState(v.status) : undefined;
  const restoreLeft = s.restoreAt ? Math.max(0, Math.ceil((s.restoreAt - clockMs) / 1000)) : 0;
  const guardianPanel = (
    <VenuePanel
      title={t("venue.title")}
      intro={t("venue.intro")}
      pulse={<AgentPulse />}
      name={net.venueKind === "mock" ? t("venue.mock") : t("venue.blend")}
      id={net.contracts.venue}
      state={vState}
      statusWord={vState ? t(`venue.${vState}` as Key) : undefined}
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
        vState && vState !== "active" && session.guardian ? (
          <>
            <Button
              kind="outline"
              size="md"
              busy={s.activating.state === "running"}
              busyLabel={t("steps.guardian.againBusy")}
              onClick={s.actions.makeActive}
              disabled={waitLeft > 0}
              reason={t("steps.guardian.limited", { s: waitLeft })}
            >
              {t("steps.guardian.again")}
            </Button>
            {restoreLeft > 0 && <p className="pd-try__small">{t("steps.guardian.restores", { time: duration(restoreLeft) })}</p>}
          </>
        ) : undefined
      }
    />
  );

  // ---- each step: its text, the region it needs, its button, its notices --------------------------------
  const cards: Record<StepId, () => { text: ReactNode; region?: ReactNode; action?: ReactNode; notices?: ReactNode }> = {
    accounts: () => ({
      text: t("steps.accounts.text"),
      action: (
        <Button busy={s.setupRunning} busyLabel={t("steps.accounts.busy")} onClick={s.actions.openAccounts}>
          {t("steps.accounts.cta")}
        </Button>
      ),
      notices: failed(s.setupFailed, s.actions.openAccounts),
    }),
    write: () => ({
      text: s.many ? t("steps.write.many.text") : t("steps.write.text", { amount: fig(draft.amount), days: draft.days }),
      region: (
        <>
          <Choice
            label={t("steps.write.who")}
            options={[["one", t("team.one")], ["many", t("team.many")]]}
            value={s.many ? "many" : "one"}
            onChange={(v) => s.actions.setMany(v === "many")}
            disabled={s.writing.state === "running"}
            cards={{
              one: { icon: <User size={22} strokeWidth={1.75} aria-hidden="true" />, hint: t("steps.write.oneHint") },
              many: { icon: <Users size={22} strokeWidth={1.75} aria-hidden="true" />, hint: t("steps.write.manyHint") },
            }}
          />
          {s.many && <TeamList title={t("team.total", { n: s.plan.length, amount: fig(s.plan.reduce((sum, p) => sum + p.amount, 0n)) })} cheques={s.plan} names={names} />}
        </>
      ),
      action: (
        <Button busy={s.writing.state === "running"} busyLabel={t(s.many ? "team.busy" : "steps.write.busy")} onClick={s.actions.writeCheque}>
          {t(s.many ? "team.cta" : "steps.write.cta")}
        </Button>
      ),
      notices: (
        <>
          {s.writing.state === "running" && <Notice kind="pending" title={t("notice.pending")} />}
          {failed(s.writing, s.actions.writeCheque)}
        </>
      ),
    }),
    cash: () => {
      const tooClose = s.cashFailed?.errorName === "TooCloseToDue";
      const q = s.quote?.q;
      return {
        text: t("steps.cash.text", { due: dueDay }),
        region: !cheque || s.isDue ? null : q ? (
          <Breakdown
            big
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
          <p className="pd-try__reading">{t("quote.reading", { id: cheque.id })}</p>
        ),
        action: (
          <>
            <Button busy={s.cashRunning} busyLabel={t("steps.cash.busy")} onClick={s.actions.cashNow} disabled={tooClose || s.isDue || s.sideBusy} reason={s.isDue ? t("steps.cash.due") : tooClose ? t("notice.tooClose") : hold.reason}>
              {t("steps.cash.cta")}
            </Button>
            {!s.cashRunning && (
              <Button kind="quiet" onClick={s.actions.skipCash}>
                {t(s.isDue ? "steps.guardian.next" : "steps.cash.skip")}
              </Button>
            )}
          </>
        ),
        notices: (
          <>
            {s.cashRunning && <Notice kind="pending" title={t("notice.pending")} />}
            {!tooClose && !s.isDue && failed(s.cashFailed, s.actions.cashNow)}
          </>
        ),
      };
    },
    cancel: () => ({
      text: t("steps.cancel.text"),
      action: (
        <Button busy={s.cancelling.state === "running"} busyLabel={t("steps.cancel.busy")} onClick={s.actions.tryCancel}>
          {t("steps.cancel.cta")}
        </Button>
      ),
      notices: failed(s.cancelling, s.actions.tryCancel),
    }),
    clock: () => ({
      text: t("steps.clock.text", { days: dueDay, real: duration(dueDay * net.daySeconds), face: cheque ? fig(BigInt(cheque.amount)) : "" }),
      region: poolPanel,
      action: (
        <Button busy={s.clockRunning} busyLabel={t("steps.clock.busy")} onClick={s.actions.runClock}>
          {t("steps.clock.cta")}
        </Button>
      ),
      notices: cancelRefusal,
    }),
    settle: () => ({
      text: s.settled
        ? t("steps.settle.auto", { amount: fig(BigInt(session.settled!.amount)), who: session.settled!.holder === "receiver" ? names.receiver : t("names.poolThe") })
        : t("steps.settle.text"),
      region: poolPanel,
      action: s.settled ? (
        <Button onClick={s.actions.seenSettled}>{t("steps.guardian.next")}</Button>
      ) : (
        <Button busy={s.settling.state === "running"} busyLabel={t("steps.settle.busy")} onClick={s.actions.settle} disabled={!s.isDue || s.sideBusy} reason={s.isDue ? hold.reason : t("steps.settle.wait", { due: dueDay, day: day ?? 0 })}>
          {t("steps.settle.cta")}
        </Button>
      ),
      notices: (
        <>
          {cancelRefusal}
          {s.settling.state === "running" && <Notice kind="pending" title={t("notice.pending")} />}
          {failed(s.settling, s.actions.settle, s.settling.errorName === "NotDue" ? t("notice.notYet") : undefined)}
        </>
      ),
    }),
    saver: () => ({
      text: t("steps.saver.text"),
      region: (
        <>
          {poolPanel}
          {s.deposited !== undefined &&
            (s.position ? (
              <Breakdown
                label={t("position.label")}
                rows={[
                  { label: t("position.deposited"), units: s.deposited },
                  { label: t("position.value"), units: s.position.value },
                ]}
                total={{ label: t("position.gain"), units: s.position.value - s.deposited }}
              />
            ) : (
              <p className="pd-try__reading">{t("position.reading")}</p>
            ))}
        </>
      ),
      action: (
        <Button busy={s.withdrawing.state === "running"} busyLabel={t("steps.saver.busy")} onClick={s.actions.withdraw} {...hold}>
          {t("steps.saver.cta")}
        </Button>
      ),
      notices: (
        <>
          {s.withdrawing.state === "running" && <Notice kind="pending" title={t("notice.pending")} />}
          {failed(s.withdrawing, s.actions.withdraw)}
        </>
      ),
    }),
    guardian: () => {
      const g = session.guardian;
      const over = !!g?.refusal;
      // Blend went back to active before the guardian was seen acting: the drill can be run again.
      const missed = !!g && !over && vState === "active" && clockMs - g.iceAt > 60_000;
      const failedToStart = s.icing.state === "failed";
      return {
        text: t(over ? "steps.guardian.done" : g && !missed ? "steps.guardian.waiting" : "steps.guardian.text"),
        region: (
          <>
            {g && !missed && (
              <BankStatus
                label={t("steps.guardian.title")}
                ticks
                lines={[
                  { text: t("steps.guardian.lineIce"), done: true, tx: g.iceTx },
                  {
                    text: !over ? t("steps.guardian.lineBacking") : g.unparked ? t("steps.guardian.lineBack", { amount: fig(BigInt(g.unparked)) }) : t("steps.guardian.lineNone"),
                    done: over,
                    tx: g.unparkTx,
                  },
                  { text: t(over ? "steps.guardian.lineRefused" : "steps.guardian.lineAsking"), done: over },
                ]}
                running={!over}
              />
            )}
            {guardianPanel}
          </>
        ),
        action:
          over || failedToStart ? (
            <Button kind={over ? "primary" : "outline"} onClick={s.actions.toBankStep}>
              {t("steps.guardian.next")}
            </Button>
          ) : (
            (!g || missed) && (
              <Button busy={s.icing.state === "running"} busyLabel={t("steps.guardian.starting")} onClick={s.actions.putOnIce} disabled={waitLeft > 0} reason={t("steps.guardian.limited", { s: waitLeft })}>
                {t("steps.guardian.start")}
              </Button>
            )
          ),
        notices: (
          <>
            {!g && s.deposited === undefined && (
              <Notice kind="info" title={t("steps.guardian.skipped")}>
                {t("steps.saver.none")}
              </Notice>
            )}
            {(s.icing.state === "running" || s.activating.state === "running") && <Notice kind="pending" title={t("notice.pending")} />}
            {failed(s.icing, s.actions.putOnIce, t("steps.guardian.offline"))}
            {over && (
              <Notice
                kind="refused"
                title={t("notice.refused")}
                foot={
                  <>
                    error 8 · {g.refusal?.name ?? "VenueNotActive"} ·{" "}
                    <a href={ON_ICE_TEST} target="_blank" rel="noreferrer">
                      test parking_in_a_venue_that_is_on_ice_is_refused{OUT}
                    </a>
                  </>
                }
              >
                {t("notice.parkRefused")}
              </Notice>
            )}
          </>
        ),
      };
    },
    bank: () => {
      const b = session.bank;
      const running = s.banking.state === "running";
      const started = running || !!b;
      const needsForm = running && !!b?.url && !b.pay && (b.status === "incomplete" || b.status === undefined);
      const sent = b?.pay ? fig(BigInt(b.pay.amount)) : fig(usdc(10));
      const status = (
        <BankStatus
          label={t("steps.bank.title")}
          note={t("steps.bank.note")}
          lines={[
            { text: t("steps.bank.signedIn"), done: !!b?.id },
            { text: t("steps.bank.form"), done: !!b?.pay || !!b?.completed || (!!b?.status && b.status !== "incomplete") },
            { text: t("steps.bank.sent", { amount: sent }), done: !!b?.paid, tx: b?.paid ? b.pay?.hash : undefined },
            { text: b?.completed && b.out ? t("steps.bank.completed", { amount: fig(usdc(b.out)) }) : t("steps.bank.completing"), done: !!b?.completed },
          ]}
          running={running}
        />
      );
      if (finished)
        return {
          text: t("try.finished"),
          region: b?.completed ? status : undefined,
          action: (
            <Button kind="outline" href={REPO}>
              {t("try.readContracts")}
            </Button>
          ),
        };
      return {
        text: t("steps.bank.text"),
        region: started ? status : undefined,
        action: (
          <>
            <Button busy={running && !(needsForm && !s.formOpen)} busyLabel={t(needsForm ? "steps.bank.waitForm" : "steps.bank.busy")} onClick={s.actions.toBank} external>
              {t(needsForm ? "steps.bank.openAgain" : "steps.bank.cta")}
            </Button>
            {!b?.pay && (
              <Button kind="quiet" onClick={s.actions.skipBank}>
                {t("steps.bank.skip")}
              </Button>
            )}
          </>
        ),
        notices: (
          <>
            {needsForm && (
              <Notice
                kind={s.formBlocked ? "failed" : s.formOpen ? "pending" : "info"}
                title={t(s.formBlocked ? "steps.bank.blockedTitle" : s.formOpen ? "steps.bank.fillTitle" : "steps.bank.closedTitle")}
                action={
                  s.formBlocked && (
                    <Button kind="quiet" href={b!.url!}>
                      {t("steps.bank.openForm")}
                    </Button>
                  )
                }
              >
                {!s.formOpen && !s.formBlocked && `${t("steps.bank.closedBody")} `}
                {t("steps.bank.fillBody")}
              </Notice>
            )}
            {failed(s.banking, s.actions.toBank, s.banking.errorName && s.banking.errorName !== "AnchorTimeout" ? t("steps.bank.stopped") : t("steps.bank.failed"))}
          </>
        ),
      };
    },
  };
  const card = cards[current]();

  // ---- the story so far ----------------------------------------------------------------------------
  const settledTo = session.settled?.holder === "receiver" ? names.receiver : t("names.poolThe");
  const story = storyRows(session, t, fig, dueDay, names.receiver);
  // Sub-steps still running land as waiting rows, then turn into the receipts above.
  const waiting = (label: string, k: string, who: StoryRow["who"]): StoryRow & { at: number } => ({ key: `wait-${k}`, who, at: Date.now(), mark: "waiting", title: label, text: t("notice.pending") });
  if (s.setupRunning)
    for (const k of SETUP_STEPS)
      if (s.setup[k].state === "running")
        story.push(waiting(k === "fund" ? t("setup.fund") : k === "open" ? t("setup.open") : k === "claim-payer" ? t("setup.claimPayer", { amount: tap(k) }) : t("setup.claimSaver", { amount: tap(k) }), k, k === "claim-payer" ? ["payer"] : k === "claim-saver" ? ["saver"] : ["payer", "receiver", "saver"]));
  if (s.cashRunning)
    for (const k of CASH_STEPS)
      if (s.cashing[k].state === "running")
        story.push(waiting(k === "deposit" ? t("cashing.deposit", { amount: tap("claim-saver") }) : t("cashing.cash", { id: cheque?.id ?? "" }), k, k === "deposit" ? ["saver"] : ["receiver", "saver"]));
  const refusedCount = (session.refusal ? 1 : 0) + (session.guardian?.refusal ? 1 : 0) + (session.attempts?.length ?? 0);
  const txCount = (session.receipts ?? []).filter((r) => r.hash).length;

  const startOver = confirming ? (
    <p className="pd-try__confirm">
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

  const language = <LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />;
  const pinned = !s.sideBusy && !(current === "guardian" && ((!!session.guardian && !session.guardian.refusal) || s.icing.state === "failed")) && !(current === "bank" && (finished || !!session.bank || s.banking.state === "running")) && !(current === "settle" && !s.isDue);

  return (
    <div className="pd-try">
      <TryBar home={t("shell.home")} nav={<PageNav page="try" />} step={stepOf} progress={(finished ? total : at) / total} clock={<DemoClock label={clockText} dayText={dayText} />} language={language} />

      <main className="pd-try__main">
        <header className="pd-try__head">
          <h1 className="pd-try__title">{t("try.title")}</h1>
          <p className="pd-try__lede">{t("try.lede")}</p>
          <div className="pd-try__phone">
            <DemoClock label={clockText} dayText={dayText} />
            {language}
          </div>
        </header>

        <div className="pd-try__cheque">
          <Cheque
            state={chequeState}
            number={cheque?.id}
            payee={names.receiver}
            payer={names.payer}
            payerId={addresses.payer}
            amount={cheque ? BigInt(cheque.amount) : draft.amount}
            memo={cheque?.memo ?? draft.memo}
            dueDay={dueDay}
            contractId={net.contracts.cheque}
            writeTx={cheque?.hash}
            closeTx={session.settled?.hash || undefined}
            soldFor={soldFor}
            linkNumber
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
              paidLine={s.settled ? t("rail.paid", { day: dueDay, who: settledTo }) : undefined}
            />
          )}
        </div>

        <section className="pd-try__step" aria-labelledby="pd-try-step">
          <p className="pd-try__eyebrow">
            {stepOf}
            {s.board.length > 0 && at < STEP_IDS.indexOf("saver") && ` · ${t("cheques.drawer.title", { id: cheque!.id })}`}
          </p>
          <h2 className="pd-try__steptitle" id="pd-try-step">
            {t(current === "write" && s.many ? "steps.write.many.title" : (`steps.${current}.title` as Key))}
          </h2>
          <p className="pd-try__text">{card.text}</p>
          {card.region && <div className="pd-try__region">{card.region}</div>}
          {card.notices}
          {card.action && <div className="pd-try__action">{card.action}</div>}
        </section>

        {s.board.length > 0 && <ChequeBoard key={cheque!.id} s={s} />}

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

        <StoryLog
          title={t("try.story")}
          rows={story}
          filter={storyFilter(t)}
          empty={t("story.empty")}
          attempt={t("story.attempt")}
          showAll={(n) => t("story.showAll", { n })}
          showFewer={t("story.showFewer")}
          summary={
            finished
              ? {
                  title: t("story.doneTitle"),
                  text: (
                    <>
                      {t("story.doneText", { refused: refusedCount, txs: txCount })}{" "}
                      <a href={`${net.explorer}/contract/${net.contracts.cheque}`} target="_blank" rel="noreferrer">
                        {net.contracts.cheque.slice(0, 4)}…{net.contracts.cheque.slice(-4)}
                        {OUT}
                      </a>
                    </>
                  ),
                  action: (
                    <Button kind="outline" size="md" href="/write" arrow>
                      {t("story.wallet")}
                    </Button>
                  ),
                }
              : undefined
          }
          foot={startOver}
        />
      </main>

      <Footer
        github={REPO}
        film={sources.film}
        contracts={[
          { name: t("shell.names.cheque"), id: net.contracts.cheque },
          { name: t("shell.names.pool"), id: net.contracts.pool },
          { name: t("shell.names.tap"), id: net.contracts.tap },
          { name: t("shell.names.venue"), id: net.contracts.venue, note: net.venueKind === "mock" ? t("shell.mock") : undefined },
        ]}
        labels={{
          testnet: t("shell.testnet"),
          github: t("shell.github"),
          film: t("shell.film"),
          contracts: t("shell.contracts"),
          theme: t("shell.theme"),
          system: t("shell.system"),
          light: t("shell.light"),
          dark: t("shell.dark"),
        }}
      />

      {/* Phone: the current step's button, pinned in reach. A disabled one stays in the card with its reason. */}
      {pinned && (
        <div className="pd-try__pin">
          <PinnedAction id={current} s={s} t={t} />
        </div>
      )}
    </div>
  );
}

/** The current step's primary button again, full width at the bottom of a phone screen. */
function PinnedAction({ id, s, t }: { id: StepId; s: ReturnType<typeof useTry>; t: (k: Key, v?: Record<string, string | number>) => string }) {
  const a = s.actions;
  const b = (busy: boolean, busyKey: Key, onClick: () => void, label: Key) => (
    <Button block busy={busy} busyLabel={t(busyKey)} onClick={onClick}>
      {t(label)}
    </Button>
  );
  switch (id) {
    case "accounts":
      return b(s.setupRunning, "steps.accounts.busy", a.openAccounts, "steps.accounts.cta");
    case "write":
      return b(s.writing.state === "running", s.many ? "team.busy" : "steps.write.busy", a.writeCheque, s.many ? "team.cta" : "steps.write.cta");
    case "cash":
      return s.isDue || s.cashFailed?.errorName === "TooCloseToDue" ? (
        <Button block onClick={a.skipCash}>
          {t(s.isDue ? "steps.guardian.next" : "steps.cash.skip")}
        </Button>
      ) : (
        b(s.cashRunning, "steps.cash.busy", a.cashNow, "steps.cash.cta")
      );
    case "cancel":
      return b(s.cancelling.state === "running", "steps.cancel.busy", a.tryCancel, "steps.cancel.cta");
    case "clock":
      return b(s.clockRunning, "steps.clock.busy", a.runClock, "steps.clock.cta");
    case "settle":
      if (s.settled) return b(false, "steps.guardian.next", a.seenSettled, "steps.guardian.next");
      return b(s.settling.state === "running", "steps.settle.busy", a.settle, "steps.settle.cta");
    case "saver":
      return b(s.withdrawing.state === "running", "steps.saver.busy", a.withdraw, "steps.saver.cta");
    case "guardian":
      return s.session.guardian?.refusal ? b(false, "steps.guardian.next", a.toBankStep, "steps.guardian.next") : b(s.icing.state === "running", "steps.guardian.starting", a.putOnIce, "steps.guardian.start");
    case "bank":
      return b(s.banking.state === "running", "steps.bank.busy", a.toBank, "steps.bank.cta");
  }
}
