// /agent (S1): the visitor's wallet lets an AI agent write cheques within limits. The agent's key is made on its owner's
// computer, which prints a link here with the agent's account in it. Only that public account ever reaches this page.
import { useCallback, useEffect, useState } from "react";
import { ALLOWANCE_LIMITS, PostdatedError, TAB_NOTICE_S, isAccountId, isWaiting, type ApprovalRequest } from "@postdated/sdk";
import { Hand } from "lucide-react";
import { AppFrame } from "../app/AppFrame.tsx";
import { walletError } from "../app/WalletStrip.tsx";
import { Button } from "../ui/Button.tsx";
import { AmountField, DayPicker, TextField } from "../ui/Fields.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { useI18n } from "../i18n/index.tsx";
import { pd } from "../lib/net.ts";
import { useWallet, walletMoved } from "../lib/wallet.ts";
import { ConnectButton } from "../write/payer.tsx";
import { AgentActivity, AgentCard, PastAgents, StoppedCard, type Mine } from "./AgentView.tsx";
import { RequestCard } from "./RequestCard.tsx";
import { Setup } from "./Setup.tsx";
import { TabsCard } from "./TabsCard.tsx";
import { DAY, STEPS, agentIn, least, past, refundable } from "./allow.ts";
import "../write/write.css";
import "./allow.css";

type Phase =
  | { at: "form" }
  | { at: "closing" | "opening" }
  | { at: "done"; id: bigint; hash: string }
  | { at: "failed"; name?: string; closed: boolean };

const ONE = 10_000_000n;
/** How often to look at what the agents have done while the page is on screen. */
const WATCH_MS = 10_000;

export function AgentPage() {
  const { t, money, parseMoney } = useI18n();
  useEffect(() => {
    document.title = `${t("allow.title")} · Postdated`;
  }, [t]);
  useEffect(() => {
    // Another agent's link pasted over this one changes only the hash, which doesn't load the page again.
    const onHash = () => location.reload();
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const { wallet, rev } = useWallet();
  const me = wallet?.address;

  // ---- what this wallet has already allowed --------------------------------------------------------
  const [mine, setMine] = useState<{ owner: string; all: Mine[]; now: number; asked: Map<bigint, ApprovalRequest> } | undefined>();
  const [unread, setUnread] = useState(false);
  const [balance, setBalance] = useState<bigint | undefined>();
  const read = useCallback(async (owner: string) => {
    const [all, now, b] = await Promise.all([pd.findAllowances({ owner }), pd.chainTime(), pd.usdcBalance(owner)]);
    const asked = await pd.lastRequests(all.filter((a) => !a.closed).map((a) => a.id));
    return { mine: { owner, all, now, asked }, b };
  }, []);
  useEffect(() => {
    if (!me) return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const look = () =>
      read(me)
        .then((r) => {
          if (!live) return;
          setMine(r.mine);
          setBalance(r.b);
          setUnread(false);
          again = setTimeout(watch, WATCH_MS);
        })
        .catch(() => {
          if (!live) return;
          setUnread(true);
          again = setTimeout(look, 5_000);
        });
    const watch = () => (document.hidden ? void (again = setTimeout(watch, WATCH_MS)) : void look());
    void look();
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [me, rev, read]);
  // When each tab was opened comes with the activity, and a tab that moved on has a new line there.
  const [tabsOpened, setTabsOpened] = useState<ReadonlyMap<bigint, number> | undefined>();
  const [tabMoves, setTabMoves] = useState(0);
  const tabMoved = useCallback(() => setTabMoves((n) => n + 1), []);
  const [stopped, setStopped] = useState<{ id: bigint; hash: string; back: bigint } | undefined>();
  // A confirmed stop counts at once, even while the node that is read still trails it.
  const all = mine && mine.owner === me ? mine.all.map((a) => (a.id === stopped?.id ? { ...a, closed: true, balance: 0n } : a)) : undefined;
  const open = all?.filter((a) => !a.closed);

  // ---- the form ------------------------------------------------------------------------------------
  const [agentText, setAgent] = useState(() => agentIn(location.hash) ?? "");
  const [linked] = useState(() => !!agentIn(location.hash));
  const [total, setTotal] = useState("1000");
  const [each, setEach] = useState("100");
  const [daily, setDaily] = useState("250");
  const [days, setDays] = useState(30);
  const [phase, setPhase] = useState<Phase>({ at: "form" });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [stopping, setStopping] = useState<{ id: bigint; at: "ask" | "sending" | "failed"; name?: string } | undefined>();
  const busy = phase.at === "closing" || phase.at === "opening" || stopping?.at === "sending";

  const agent = agentText.trim();
  const agentProblem = agent === "" ? undefined : !isAccountId(agent) ? t("write.problem.address") : agent === me ? t("allow.problem.self") : undefined;
  // One agent, one allowance: limits are fixed on chain, so new ones replace the old allowance.
  const old = open?.find((a) => a.agent === agent);
  const spare = balance === undefined || !open ? undefined : refundable(balance, old && BigInt(old.balance));

  const [units, eachUnits, dailyUnits] = [parseMoney(total), parseMoney(each), parseMoney(daily)];
  const problem = (text: string, u: bigint | undefined, most: bigint) => (text === "" ? undefined : !u || u < ONE ? t("write.problem.min") : u > most ? t("allow.problem.most", { amount: money(most) }) : undefined);
  const totalProblem =
    problem(total, units, ALLOWANCE_LIMITS.balance) ?? (units && spare !== undefined && units > spare ? t(old ? "allow.problem.withOld" : "wallet.tooMuch", { amount: money(spare) }) : undefined);
  const eachProblem = problem(each, eachUnits, ALLOWANCE_LIMITS.perCheque);
  const dailyProblem = problem(daily, dailyUnits, ALLOWANCE_LIMITS.perDay) ?? (eachUnits && dailyUnits && dailyUnits < eachUnits ? t("allow.problem.daily") : undefined);
  const ready = !!wallet && spare !== undefined && !!agent && !agentProblem && !!units && !totalProblem && !!eachUnits && !eachProblem && !!dailyUnits && !dailyProblem && !busy;

  const edit = (a: Mine) => {
    setEditing(true);
    setAgent(a.agent);
    // Written the way this language writes amounts, so the form reads it back.
    const plain = (u: bigint) => money(BigInt(u), 0).replace(/[^\d.,]/g, "");
    setTotal(plain(a.balance));
    setEach(plain(a.per_cheque));
    setDaily(plain(a.per_day));
    setPhase({ at: "form" });
    requestAnimationFrame(() => document.getElementById("pd-allow-form")?.scrollIntoView({ block: "start" }));
  };

  /** A stopped agent gets a new allowance: its old limits are the start, the amount is the owner's to choose. */
  const again = (a: Mine) => {
    edit(a);
    setTotal("1000");
  };

  const cancel = () => {
    setEditing(false);
    setAdding(false);
    setPhase({ at: "form" });
  };

  const submit = async () => {
    if (!ready || !wallet || !units || !eachUnits || !dailyUnits) return;
    let closed = false;
    let amount = units;
    try {
      if (old) {
        setPhase({ at: "closing" });
        const back = (await pd.closeAllowance(wallet.signer, old.id)).value;
        closed = true;
        // The agent may have written a cheque since the page read what was left.
        amount = least(units, back, BigInt(old.balance));
        // Testnet's nodes can trail each other, so the money that came back may take a moment to show.
        for (let n = 0; n < 10 && (await pd.usdcBalance(wallet.address)) < amount; n++) await new Promise((r) => setTimeout(r, 2_000));
      }
      setPhase({ at: "opening" });
      const expires = BigInt((await pd.chainTime()) + days * DAY);
      const r = await pd.openAllowance(wallet.signer, { agent, perCheque: eachUnits, perDay: dailyUnits, expires, amount });
      setPhase({ at: "done", id: r.value, hash: r.hash });
      setStopped(undefined);
      setEditing(false);
      setAdding(false);
    } catch (e) {
      setPhase({ at: "failed", name: e instanceof PostdatedError ? e.errorName : undefined, closed });
    }
    walletMoved();
  };

  const stop = async (id: bigint) => {
    if (!wallet) return;
    setStopping({ id, at: "sending" });
    try {
      const r = await pd.closeAllowance(wallet.signer, id);
      setStopped({ id, hash: r.hash, back: r.value });
      setStopping(undefined);
      if (phase.at === "done" && phase.id === id) setPhase({ at: "form" });
    } catch (e) {
      setStopping({ id, at: "failed", name: e instanceof PostdatedError ? e.errorName : undefined });
    }
    walletMoved();
  };

  // Opened from its link, or with Manage agent: this agent's own page, once it has an allowance.
  const own = linked ? open?.find((a) => a.agent === agentIn(location.hash)) : undefined;
  const history = linked ? all?.filter((a) => a.agent === agentIn(location.hash)) : undefined;
  const request = own && mine!.asked.get(own.id);
  // Read the activity again on an answer, and once the chain that is read shows the stop.
  const answers = `${request ? `${request.id}:${request.answer}` : ""}/${mine?.all.find((a) => a.id === stopped?.id)?.closed ?? ""}`;
  const sending = phase.at === "closing" || phase.at === "opening";
  // The form: for a first agent, for one more when asked for, and for new limits.
  const form = !!open && phase.at !== "done" && (own || history?.length ? editing || sending || phase.at === "failed" : linked || !open.length || adding || sending || phase.at === "failed");
  // This agent was stopped and has no allowance now.
  const gone = !own && phase.at !== "done" ? history?.[0] : undefined;
  const before = !linked && all ? past(all) : [];
  const command = <Setup more={!!open?.length} />;

  const drawer = (
    <div className="pd-write__drawer">
      <h2 className="pd-write__dtitle">{t("allow.rules")}</h2>
      <dl className="pd-allow__rules">
        <dt>{t("allow.can")}</dt>
        <dd>{t("allow.canText")}</dd>
        <dt>{t("allow.cannot")}</dt>
        <dd>{t("allow.cannotText")}</dd>
        <dt>{t("allow.several")}</dt>
        <dd>{t("allow.severalText")}</dd>
        <dt>{t("allow.tabsRule")}</dt>
        <dd>{t("allow.tabsText")}</dd>
        <dt>{t("allow.fees")}</dt>
        <dd>{t("allow.feesText")}</dd>
        <dt>{t("allow.keys")}</dt>
        <dd>{t("allow.keysText")}</dd>
      </dl>
    </div>
  );

  const s = own && stopping?.id === own.id ? stopping : undefined;
  return (
    <AppFrame page="write" drawer={drawer} drawerLabel={t("allow.rules")} inline>
      <header className="pd-write__head">
        {linked && !!all?.length && (
          <p className="pd-write__switch">
            <a href="/agent">← {t("allow.back")}</a>
          </p>
        )}
        <h1 className="pd-write__title">{own || gone ? t("allow.one", { id: shortId((own ?? gone)!.agent) }) : t("allow.title")}</h1>
        {!own && !gone && <p className="pd-write__lede">{t("allow.lede")}</p>}
      </header>

      {!wallet ? (
        <>
          {!linked && command}
          <div className="pd-write__anon">
            <p>{t("allow.anon")}</p>
            <ConnectButton kind="primary" />
          </div>
        </>
      ) : (
        <>
          {!open && <Notice kind="pending">{t(unread ? "allow.unread" : "strip.reading")}</Notice>}

          {stopped && !own && linked && phase.at !== "done" && (
            <Notice kind="info" title={t("allow.stoppedTitle")}>
              {t("allow.stopped", { amount: money(stopped.back) })}
              <span className="pd-write__tx">
                {t("allow.number", { id: String(stopped.id) })} <Id value={stopped.hash} kind="tx" copy={false} />
              </span>
            </Notice>
          )}
          {gone && !form && <StoppedCard a={gone} onAgain={() => again(gone)} />}
          {own && <RequestCard key={String(own.id)} a={own} latest={mine!.asked.get(own.id)} now={mine!.now} signer={wallet.signer} />}
          {own ? (
            <AgentCard a={own} now={mine!.now}>
              {s?.at === "ask" ? (
                <div className="pd-allow__ask">
                  <p>{t("allow.stopAsk", { amount: money(BigInt(own.balance)) })}</p>
                  {own.tabs.length > 0 && <p>{t("allow.stopTabs", { s: TAB_NOTICE_S })}</p>}
                  <div className="pd-write__actions">
                    <Button size="md" onClick={() => void stop(own.id)}>
                      {t("allow.stop")}
                    </Button>
                    <Button kind="outline" size="md" onClick={() => setStopping(undefined)}>
                      {t("allow.keep")}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="pd-write__actions">
                  <Button size="md" disabled={busy || form} onClick={() => edit(own)}>
                    {t("allow.change")}
                  </Button>
                  <Button kind="outline" size="md" busy={s?.at === "sending"} busyLabel={t("allow.approve")} disabled={busy} onClick={() => setStopping({ id: own.id, at: "ask" })}>
                    {t("allow.stop")}
                  </Button>
                </div>
              )}
              {s?.at === "failed" && (
                <Notice kind="failed" title={t("notice.failed")}>
                  {walletError(t, s.name) ?? t("allow.stopFailed")}
                </Notice>
              )}
            </AgentCard>
          ) : (
            !linked &&
            !!open?.length && (
              <section className="pd-allow__list" aria-label={t("allow.yours")}>
                <h2 className="pd-write__dtitle">{t("allow.yours")}</h2>
                <ul>
                  {open.map((a) => (
                    <li key={String(a.id)}>
                      <AgentCard a={a} now={mine!.now}>
                        {isWaiting(mine!.asked.get(a.id), mine!.now) && (
                          <p className="pd-allow__flag">
                            <Hand size={18} strokeWidth={1.75} aria-hidden="true" />
                            {t("allow.request.flag", { amount: money(BigInt(mine!.asked.get(a.id)!.total)) })}
                          </p>
                        )}
                        <div className="pd-write__actions">
                          <Button size="md" href={`/agent#agent=${a.agent}`} arrow>
                            {t(isWaiting(mine!.asked.get(a.id), mine!.now) ? "allow.request.review" : "allow.manage")}
                          </Button>
                        </div>
                      </AgentCard>
                    </li>
                  ))}
                </ul>
              </section>
            )
          )}

          {!linked && !!open?.length && !adding && phase.at === "form" && (
            <section className="pd-allow__more">
              <h2 className="pd-write__dtitle">{t("allow.moreTitle")}</h2>
              <p>{t("allow.more")}</p>
              <Button kind="outline" size="md" onClick={() => setAdding(true)}>
                {t("allow.moreCta")}
              </Button>
            </section>
          )}
          {!linked && form && command}

          {phase.at === "done" ? (
            <Notice kind="info" title={t("allow.doneTitle")}>
              {t("allow.done")}
              <span className="pd-write__tx">
                {t("allow.number", { id: String(phase.id) })} <Id value={phase.hash} kind="tx" copy={false} />
              </span>
            </Notice>
          ) : form ? (
            <form
              id="pd-allow-form"
              className="pd-write__form"
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
            >
              <TextField label={t("allow.agent")} value={agentText} onChange={setAgent} placeholder="G…" mono problem={agentProblem} help={t(linked ? "allow.agentLinked" : "allow.agentHelp")} disabled={busy} />
              <AmountField label={t("allow.total")} value={total} onChange={setTotal} problem={totalProblem} help={balance !== undefined ? t("wallet.balance", { amount: money(balance, 2, 2) }) : undefined} disabled={busy} />
              <AmountField label={t("allow.each")} value={each} onChange={setEach} problem={eachProblem} help={t("allow.most", { amount: money(ALLOWANCE_LIMITS.perCheque, 0) })} disabled={busy} />
              <AmountField label={t("allow.daily")} value={daily} onChange={setDaily} problem={dailyProblem} help={t("allow.most", { amount: money(ALLOWANCE_LIMITS.perDay, 0) })} disabled={busy} />
              <DayPicker label={t("allow.days")} days={STEPS} value={days} onChange={setDays} help={t("allow.daysHelp")} disabled={busy} />
              {old && <Notice kind="info">{t("allow.replaces")}{old.tabs.length > 0 && ` ${t("allow.stopTabs", { s: TAB_NOTICE_S })}`}</Notice>}
              {phase.at === "failed" && (
                <Notice kind="failed" title={t("notice.failed")}>
                  {phase.closed ? t("allow.halfway") : (walletError(t, phase.name) ?? t("allow.failed"))}
                </Notice>
              )}
              <div className="pd-write__actions">
                <Button busy={phase.at === "closing" || phase.at === "opening"} busyLabel={t(phase.at === "closing" ? "allow.approveOld" : "allow.approve")} disabled={!ready} reason={!agent ? t("allow.needAgent") : undefined} onClick={() => void submit()}>
                  {t(old ? "allow.ctaChange" : "allow.cta")}
                </Button>
                {(own ?? (gone || adding)) && !sending && (
                  <Button kind="outline" onClick={cancel}>
                    {t("allow.cancel")}
                  </Button>
                )}
              </div>
            </form>
          ) : null}

          {!!history?.length && !((own || gone) && form) && <TabsCard key={agent} ids={history.flatMap((a) => a.tabs)} now={mine!.now} signer={wallet.signer} opened={tabsOpened} onChange={tabMoved} />}
          {!!history?.length && !((own || gone) && form) && <AgentActivity key={`${agent}-activity`} all={history} asked={`${answers}/${tabMoves}`} onTabs={setTabsOpened} />}
          {before.length > 0 && <PastAgents all={before} />}
        </>
      )}
    </AppFrame>
  );
}
