// One agent, for the wallet that owns its allowance: what it may still do, and everything it did, read from the chain.
import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, CircleSlash, FileSignature, Hand, OctagonPause, Plus, ReceiptText, SlidersHorizontal, Undo2 } from "lucide-react";
import { Status, type Allowance, type Cheque } from "@postdated/sdk";
import { cleanMemo } from "@postdated/sdk/request";
import { Figure } from "../ui/Figure.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Button } from "../ui/Button.tsx";
import { useI18n } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import { leftToday, tell, type Told } from "./allow.ts";

export type Mine = Allowance & { id: bigint };

/** The numbers an owner looks for, then what they can do about them. */
export function AgentCard({ a, now, children }: { a: Mine; now: number; children: ReactNode }) {
  const { t, money, locale } = useI18n();
  const ended = Number(a.expires) <= now;
  const until = new Date(Number(a.expires) * 1000).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
  return (
    <section className="pd-allow__card" aria-label={t("allow.agent")}>
      <p className="pd-allow__who">
        <Id value={a.agent} kind="account" />
        <span className="pd-allow__no">{t("allow.number", { id: String(a.id) })}</span>
      </p>
      <p className="pd-allow__left">{t("allow.left", { amount: money(BigInt(a.balance)) })}</p>
      <dl className="pd-allow__facts">
        <div>
          <dt>{t("allow.each")}</dt>
          <dd>{money(BigInt(a.per_cheque))}</dd>
        </div>
        <div>
          <dt>{t("allow.leftToday")}</dt>
          <dd>{t("allow.leftOf", { left: money(leftToday(a, now)), all: money(BigInt(a.per_day)) })}</dd>
        </div>
        <div>
          <dt>{t(ended ? "allow.endedOn" : "allow.runsUntil")}</dt>
          <dd>{until}</dd>
        </div>
      </dl>
      {children}
    </section>
  );
}

/** An agent its owner stopped: what it was allowed, and the way back. */
export function StoppedCard({ a, onAgain }: { a: Mine; onAgain: () => void }) {
  const { t, money } = useI18n();
  return (
    <section className="pd-allow__card" aria-label={t("allow.agent")}>
      <p className="pd-allow__who">
        <Id value={a.agent} kind="account" />
        <span className="pd-allow__no">{t("allow.number", { id: String(a.id) })}</span>
      </p>
      <p>{t("allow.isStopped")}</p>
      <p className="pd-allow__sub">{t("allow.limits", { each: money(BigInt(a.per_cheque)), daily: money(BigInt(a.per_day)) })}</p>
      <div className="pd-write__actions">
        <Button kind="outline" size="md" onClick={onAgain}>
          {t("allow.again")}
        </Button>
      </div>
    </section>
  );
}

/** Agents with no allowance any more. Each keeps its own page. */
export function PastAgents({ all }: { all: Mine[] }) {
  const { t, money } = useI18n();
  return (
    <section className="pd-list pd-allow__past" aria-label={t("allow.past")}>
      <header className="pd-list__head">
        <h2 className="pd-list__title">{t("allow.past")}</h2>
      </header>
      <ul className="pd-list__rows">
        {all.map((a) => (
          <li key={a.agent} className="pd-allow__event">
            <span className="pd-allow__mark">{MARK.closed}</span>
            <span className="pd-allow__what">
              <span className="pd-allow__name">{t("allow.one", { id: shortId(a.agent) })}</span>
              <span className="pd-allow__sub">{t("allow.number", { id: String(a.id) })}</span>
              <span className="pd-allow__sub">{t("allow.limits", { each: money(BigInt(a.per_cheque)), daily: money(BigInt(a.per_day)) })}</span>
            </span>
            <Button kind="outline" size="md" href={`/agent#agent=${a.agent}`}>
              {t("allow.pastCta")}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ICON = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;
const MARK = { wrote: <FileSignature {...ICON} />, opened: <SlidersHorizontal {...ICON} />, toppedUp: <Plus {...ICON} />, closed: <OctagonPause {...ICON} />, tabOpened: <ReceiptText {...ICON} />, tabEnded: <Undo2 {...ICON} />, requested: <Hand {...ICON} />, approved: <CircleCheck {...ICON} />, declined: <CircleSlash {...ICON} /> };

/** `all` is every allowance this owner gave this agent, closed ones too. It is read again whenever one of them or `asked` changes. */
export function AgentActivity({ all, asked = "" }: { all: Mine[]; asked?: string }) {
  const { t, money, locale } = useI18n();
  const [got, setGot] = useState<{ events: Told[]; cheques: Map<bigint, Cheque> } | undefined>();
  const [failed, setFailed] = useState(false);
  const state = all.map((a) => `${a.id}:${a.balance}:${a.closed}:${a.tabs.length}`).join();
  useEffect(() => {
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      try {
        const events = tell(await pd.allowanceEvents(state.split(",").map((s) => BigInt(s.split(":")[0]!))));
        const cheques = await pd.getCheques(events.flatMap((e) => (e.kind === "wrote" ? [e.cheque] : [])));
        if (!live) return;
        setGot({ events, cheques: new Map(cheques.map((c) => [BigInt(c.id), c])) });
        setFailed(false);
      } catch {
        if (!live) return;
        setFailed(true);
        again = setTimeout(look, 5_000);
      }
    };
    void look();
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [state, asked]);

  const chip = (c?: Cheque) => {
    if (!c) return null;
    const kind = c.status === Status.Settled ? "paid" : c.status === Status.Released ? "returned" : c.holder === net.contracts.pool ? "held" : "locked";
    return <span className={`pd-list__chip pd-list__chip--${kind}`}>{t(`allow.activity.state.${kind}`)}</span>;
  };
  const when = (at: number) => new Date(at * 1000).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <section className="pd-list" aria-label={t("allow.activity.title")}>
      <header className="pd-list__head">
        <h2 className="pd-list__title">{t("allow.activity.title")}</h2>
        <span className="pd-list__sub">{t("allow.activity.week")}</span>
      </header>
      {!got ? (
        <p className="pd-list__status" role="status">{t(failed ? "allow.unread" : "allow.activity.reading")}</p>
      ) : (
        <>
          {!got.events.some((e) => e.kind === "wrote" || e.kind === "tabOpened") && <p className="pd-list__status">{t(all.some((a) => !a.closed) ? "allow.activity.none" : "allow.activity.quiet")}</p>}
          <ol className="pd-list__rows">
            {got.events.map((e) => {
              const c = e.kind === "wrote" ? got.cheques.get(e.cheque) : undefined;
              const memo = c ? cleanMemo(c.memo).trim() : "";
              return (
                <li key={`${e.tx}-${e.kind}-${e.kind === "wrote" ? e.cheque : "tab" in e ? e.tab : ""}`} className="pd-allow__event">
                  <span className="pd-allow__mark">{MARK[e.kind]}</span>
                  <span className="pd-allow__what">
                    <span className="pd-allow__name">
                      {e.kind === "wrote" ? <a href={`/cheques/${e.cheque}`}>{t("allow.activity.wrote", { id: String(e.cheque), name: shortId(e.to) })}</a> : e.kind === "tabOpened" ? t("allow.activity.tabOpened", { id: String(e.tab), name: shortId(e.to) }) : e.kind === "tabEnded" ? t("allow.activity.tabEnded", { id: String(e.tab) }) : t(e.kind === "opened" && e.changed ? "allow.activity.changed" : `allow.activity.${e.kind}`)}
                    </span>
                    {e.kind === "opened" && <span className="pd-allow__sub">{t("allow.limits", { each: money(e.perCheque), daily: money(e.perDay) })}</span>}
                    {(e.kind === "requested" || e.kind === "approved" || e.kind === "declined") && e.count !== undefined && <span className="pd-allow__sub">{t("allow.activity.count", { n: e.count })}</span>}
                    {e.kind === "tabEnded" && <span className="pd-allow__sub">{t("allow.activity.tabPaid", { paid: money(e.paid), back: money(e.amount) })}</span>}
                    {memo && <span className="pd-allow__sub">{memo}</span>}
                    <span className="pd-allow__sub">
                      {when(e.at)} <Id value={e.tx} kind="tx" copy={false} />
                    </span>
                  </span>
                  <span className="pd-allow__sum">
                    {/* An approved list's cheques are the lines below it, each with its own amount. */}
                    {e.kind !== "approved" && e.kind !== "tabEnded" && e.amount > 0n && <Figure units={e.amount} size="body" tab unit={false} />}
                    {chip(c)}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
