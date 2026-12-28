// /pool (S1): the Cash now pool for savers. The stat sentence, the pool's three figures, the cheques it holds
// by due date, and where its spare cash sits; the drawer holds the saver's position with Deposit and Withdraw.
import { useEffect, useRef, useState } from "react";
import { venueState, type Drill } from "@postdated/sdk";
import { AppFrame } from "../app/AppFrame.tsx";
import { AgentHistory } from "../agent/AgentHistory.tsx";
import { AgentPulse } from "../agent/AgentPulse.tsx";
import { DrillReplay } from "../agent/DrillReplay.tsx";
import { RECORDED, replayable, useAgentRecord, useOnScreen } from "../agent/useAgent.ts";
import { LiveLine } from "../ui/AppBar.tsx";
import { Breakdown } from "../ui/Breakdown.tsx";
import { Button } from "../ui/Button.tsx";
import { AmountField } from "../ui/Fields.tsx";
import { Id } from "../ui/Id.tsx";
import { Ladder } from "../ui/Ladder.tsx";
import { Notice } from "../ui/Notice.tsx";
import { PoolPanel } from "../ui/PoolPanel.tsx";
import { StatSentence } from "../ui/StatSentence.tsx";
import { VenuePanel } from "../ui/VenuePanel.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n, type Key } from "../i18n/index.tsx";
import { useChainNow } from "../lib/hooks.ts";
import { net } from "../lib/net.ts";
import { walletError } from "../app/WalletStrip.tsx";
import { CENT, usePool, type Move } from "./usePool.ts";
import "./pool-page.css";

const USDC = 10_000_000n;

export function PoolPage() {
  const { t, lang } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const { now, synced } = useChainNow();
  const p = usePool();
  const ds = net.daySeconds;
  useEffect(() => {
    document.title = `${t("poolPage.title")} · Postdated`;
  }, [t]);

  // ---- the Guardian agent: its record, and the drill on replay ----------------------------------------
  const agentRef = useRef<HTMLDivElement>(null);
  const agent = useAgentRecord(useOnScreen(agentRef));
  const [picked, setPicked] = useState<Drill>();
  const [plays, setPlays] = useState(0);
  // Until one is picked, the newest when the page opened: a drill in progress mustn't cut a replay short.
  const [first, setFirst] = useState<Drill>();
  useEffect(() => {
    if (!first && (agent.record || agent.failed)) setFirst(agent.record?.drills.find(replayable) ?? RECORDED);
  }, [first, agent.record, agent.failed]);
  const drill = picked ?? first;
  // The section is drawn by React, so the browser can't find #agent by itself.
  useEffect(() => {
    if (location.hash === "#agent") agentRef.current?.scrollIntoView();
  }, []);

  const v = p.venue;
  const state = v ? venueState(v.status) : undefined;
  const inCheques = v ? v.value - v.cash - v.parked : undefined;
  const ladder = (p.held ?? []).map((r) => {
    const id = r.cheque.id.toString();
    return { id, dueIn: Math.max(0, (Number(r.cheque.due) - now) / ds), amount: BigInt(r.cheque.amount), href: `/cheques/${id}` };
  });
  // The next 60 days, stretched in 30-day steps to the furthest cheque so every one the pool holds shows.
  const furthest = ladder.reduce((m, i) => Math.max(m, i.dueIn), 0);
  const span = furthest <= 60 ? 60 : Math.ceil(furthest / 30) * 30;
  // The lock colour only when every cheque behind the figure is linked in the ladder.
  const allLinked = !!v && v.held > 0 && p.held !== undefined && ladder.length === v.held && (p.held ?? []).every((r) => !!r.writeTx);
  const pct = (bps: number) => `${new Intl.NumberFormat(lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(bps / 100)}%`;
  const rate = p.terms ? t("pool.rate", { rate: pct(p.terms.rateBps) }) : undefined;

  const hasShares = !!p.position && p.position.shares > 0n;
  const deposited = p.position && p.position.shares === 0n ? 0n : p.deposited;
  const gain = p.position && deposited !== undefined ? (p.position.value > deposited ? p.position.value - deposited : 0n) : undefined;

  // ---- the stat sentence ---------------------------------------------------------------------------
  let stat: { text?: string; figures: Record<string, { units: bigint; lock?: boolean } | string> } = { figures: {} };
  if (v && inCheques !== undefined) {
    const base = { cash: { units: v.cash }, inCheques: { units: inCheques, lock: allLinked } };
    stat =
      p.saver && gain !== undefined && hasShares
        ? { text: t("poolPage.stat.saver"), figures: { ...base, gain: { units: gain } } }
        : { text: t("cheques.stat.saver"), figures: base };
  }

  // ---- the demo admin's switch, with its limit ------------------------------------------------------
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!p.waitUntil) return;
    const timer = setInterval(() => rerender((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [p.waitUntil]);
  const waitS = p.waitUntil ? Math.ceil((p.waitUntil - Date.now()) / 1000) : 0;
  const onIce = !!v && v.status > 1;
  const control = (
    <>
      <Button kind="outline" size="md" busy={p.switching} busyLabel={t(onIce ? "steps.guardian.againBusy" : "steps.guardian.busy")} disabled={waitS > 0} reason={waitS > 0 ? t("steps.guardian.limited", { s: waitS }) : undefined} onClick={() => void p.switchVenue(onIce ? "active" : "ice")}>
        {t(onIce ? "steps.guardian.again" : "steps.guardian.cta")}
      </Button>
      {p.offline && <Notice kind="info">{t("poolPage.servicesDown")}</Notice>}
    </>
  );

  return (
    <AppFrame page="pool" drawer={<SaverDrawer p={p} deposited={deposited} gain={gain} fig={fig} />} drawerLabel={t("poolPage.drawer.title")} inline>
      <LiveLine live={synced && !!v} text={v ? t("app.live", { s: ds }) : t("app.reading")} />
      <StatSentence text={stat.text} figures={stat.figures} reading={t("poolPage.stat.reading")} />

      <PoolPanel
        title={t("pool.title")}
        rate={rate}
        reading="—"
        stats={[
          { label: t("pool.cash"), units: v?.cash, help: t("pool.cashHelp") },
          { label: t("pool.inCheques"), units: inCheques, help: t("pool.inChequesHelp"), locked: allLinked },
          { label: t(net.venueKind === "mock" ? "pool.parkedInMock" : "pool.parked"), units: v?.parked, help: state ? t(`venue.${state}` as Key) : t("pool.parkedHelp") },
        ]}
      >
        {p.failed && !v && <Notice kind="failed" title={t("notice.failed")}>{t("pool.failed")}</Notice>}
      </PoolPanel>

      <section className="pd-poolpage__ladder" aria-label={t("poolPage.ladder")}>
        <h2 className="pd-poolpage__h">{t("poolPage.ladder")}</h2>
        <Ladder
          items={ladder}
          span={span}
          height={240}
          empty={p.held === undefined ? t("pool.reading") : t("pool.ladderEmpty")}
          todayLabel={t("pool.today")}
          dayLabel={(n) => t("shell.day", { n })}
          itemLabel={(i, amount) => t("pool.ladderItem", { no: i.id.padStart(4, "0"), amount, days: Math.round(i.dueIn) })}
        />
        <p className="pd-poolpage__note">{t("poolPage.ladderNote")}</p>
      </section>

      <div id="agent" className="pd-poolpage__agent" ref={agentRef}>
      <VenuePanel
        title={t("venue.title")}
        intro={t("venue.intro")}
        pulse={<AgentPulse />}
        name={net.venueKind === "mock" ? t("venue.mock") : t("venue.blend")}
        id={net.contracts.venue}
        state={state}
        statusWord={state ? t(`venue.${state}` as Key) : undefined}
        parkedLabel={t("venue.parked")}
        parked={v?.parked}
        reading={p.failed && !v ? t("venue.failed") : t("venue.reading")}
        control={control}
      />
      {drill && <DrillReplay key={`${drill.ice.tx}:${plays}`} drill={drill} />}
      <AgentHistory record={agent.record} failed={agent.failed} onReplay={(d) => { setPicked(d); setPlays((n) => n + 1); }} />
      </div>
    </AppFrame>
  );
}

/** The drawer: the saver's position and its two moves; without a session, what saving is. */
function SaverDrawer({ p, deposited, gain, fig }: { p: ReturnType<typeof usePool>; deposited?: bigint; gain?: bigint; fig: (u: bigint) => string }) {
  const { t, parseMoney } = useI18n();
  const [inText, setInText] = useState("");
  const [outText, setOutText] = useState("");

  if (!p.saver) {
    return (
      <div className="pd-poolpage__drawer">
        <h2 className="pd-poolpage__dtitle">{t("poolPage.drawer.title")}</h2>
        <p className="pd-poolpage__remit">{t("poolPage.drawer.anon")}</p>
        <Button href="/try" arrow block>
          {t("app.run")}
        </Button>
      </div>
    );
  }

  const pos = p.position;
  const inUnits = parseMoney(inText);
  const outUnits = parseMoney(outText);
  const inProblem =
    inText === "" ? undefined : inUnits === undefined || inUnits < USDC ? t("poolPage.drawer.min") : p.balance !== undefined && inUnits > p.balance ? t(p.wallet ? "wallet.tooMuch" : "poolPage.drawer.tooMuch", { amount: fig(p.balance) }) : undefined;
  const outProblem =
    outText === "" || !pos ? undefined : outUnits === undefined || outUnits <= 0n ? t("poolPage.drawer.min") : outUnits >= pos.value + CENT ? t("poolPage.drawer.overValue", { amount: fig(pos.value) }) : undefined;
  const cash = p.venue?.cash;

  return (
    <div className="pd-poolpage__drawer">
      <h2 className="pd-poolpage__dtitle">{t("poolPage.drawer.title")}</h2>
      {pos === undefined ? (
        <p className="pd-poolpage__remit">{t("poolPage.drawer.reading")}</p>
      ) : (
        <Breakdown
          label={t("poolPage.drawer.position")}
          rows={
            deposited === undefined
              ? []
              : [
                  { label: t("poolPage.drawer.deposited"), units: deposited },
                  { label: t("poolPage.drawer.value"), units: pos.value },
                ]
          }
          total={deposited === undefined ? { label: t("poolPage.drawer.value"), units: pos.value } : { label: t("poolPage.drawer.gain"), units: gain ?? 0n }}
          note={pos.totalShares > 0n ? t("poolPage.drawer.share", { pct: ((Number(pos.shares) / Number(pos.totalShares)) * 100).toFixed(2) }) : undefined}
        />
      )}

      <div className="pd-poolpage__move">
        <AmountField
          label={t("poolPage.drawer.depositLabel")}
          value={inText}
          onChange={setInText}
          placeholder={t("write.amountHint")}
          problem={inProblem}
          help={p.balance !== undefined ? t(p.wallet ? "wallet.balance" : "poolPage.drawer.balance", { amount: fig(p.balance) }) : undefined}
          disabled={p.depositing.state === "busy"}
        />
        <Button kind="primary" size="md" block busy={p.depositing.state === "busy"} busyLabel={t("cheques.drawer.busy")} disabled={!inUnits || !!inProblem} reason={inUnits || inProblem ? undefined : t("write.needAmount")} onClick={() => inUnits && void p.deposit(inUnits).then(() => setInText(""))}>
          {t("poolPage.drawer.deposit")}
        </Button>
        <MoveResult move={p.depositing} done={(a) => t("poolPage.drawer.deposited1", { amount: fig(a) })} fig={fig} cash={cash} />
      </div>

      <div className="pd-poolpage__move">
        <AmountField
          label={t("poolPage.drawer.withdrawLabel")}
          value={outText}
          onChange={setOutText}
          placeholder={t("write.amountHint")}
          problem={outProblem}
          help={
            pos && pos.value > 0n ? (
              <button type="button" className="pd-poolpage__all" onClick={() => setOutText(fig(pos.value))}>
                {t("poolPage.drawer.all", { amount: fig(pos.value) })}
              </button>
            ) : (
              t("poolPage.drawer.nothing")
            )
          }
          disabled={p.withdrawing.state === "busy" || !pos || pos.shares === 0n}
        />
        <Button kind="outline" size="md" block busy={p.withdrawing.state === "busy"} busyLabel={t("cheques.drawer.busy")} disabled={!outUnits || !!outProblem || !pos || pos.shares === 0n} reason={outUnits || outProblem || !pos || pos.shares === 0n ? undefined : t("write.needAmount")} onClick={() => outUnits && void p.withdraw(outUnits).then(() => setOutText(""))}>
          {t("poolPage.drawer.withdraw")}
        </Button>
        <MoveResult move={p.withdrawing} done={(a) => t("poolPage.drawer.withdrew", { amount: fig(a) })} fig={fig} cash={cash} />
      </div>
    </div>
  );
}

function MoveResult({ move, done, fig, cash }: { move: Move; done: (amount: bigint) => string; fig: (u: bigint) => string; cash?: bigint }) {
  const { t } = useI18n();
  if (move.state === "done")
    return (
      <p className="pd-poolpage__done">
        {done(move.amount)} <Id value={move.hash} kind="tx" copy={false} />
      </p>
    );
  if (move.state !== "failed") return null;
  const text = walletError(t, move.name) ?? (move.name === "InsufficientLiquidity" ? t("poolPage.drawer.noCash", { amount: cash !== undefined ? fig(cash) : "—" }) : move.name === "InsufficientShares" ? t("poolPage.drawer.noShares") : t("poolPage.drawer.failed"));
  return (
    <Notice kind="failed" title={t("notice.failed")}>
      {text}
    </Notice>
  );
}
