// /cheques (S1): the live line, the stat sentence, the cheque list and the story so far, with the payments in
// the side panel. A cheque opens on its
// own page, /cheques/:id (ChequePage), drawn from the same reads.
import { useEffect, useState } from "react";
import { Status } from "@postdated/sdk";
import { LiveLine, type AppRole } from "../ui/AppBar.tsx";
import { AppFrame } from "../app/AppFrame.tsx";
import { Button } from "../ui/Button.tsx";
import { ChequeList, type ChequeListRow, type ChipKind } from "../ui/ChequeList.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { StatSentence } from "../ui/StatSentence.tsx";
import { StoryLog } from "../ui/StoryLog.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n, type Key } from "../i18n/index.tsx";
import { useChainNow } from "../lib/hooks.ts";
import { net } from "../lib/net.ts";
import { loadAsked, saveAsked, unanswered } from "../lib/asked.ts";
import { storyFilter, storyRows } from "../try/story.ts";
import { ChequePage } from "./ChequePage.tsx";
import { AskedList } from "./AskedList.tsx";
import { Payments, paymentsOf } from "./Payments.tsx";
import { useCheques, type Row } from "./useCheques.ts";
import "./cheques.css";

const idFromPath = () => /^\/cheques\/(\d+)\/?$/.exec(location.pathname)?.[1];

export function ChequesPage() {
  const { t } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const { now, synced } = useChainNow();
  const [selectedId, setSelectedId] = useState<string | undefined>(idFromPath);
  const c = useCheques(selectedId);
  const [role, setRole] = useState<AppRole>("holder");
  const [tab, setTab] = useState("open");
  useEffect(() => {
    document.title = selectedId ? `${t("cheques.drawer.title", { id: selectedId })} · Postdated` : t("cheques.meta");
  }, [t, selectedId]);
  useEffect(() => {
    const onPop = () => setSelectedId(idFromPath());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const select = (id?: string) => {
    setSelectedId(id);
    history.pushState(null, "", id ? `/cheques/${id}` : "/cheques");
    scrollTo(0, 0);
  };

  // ---- who is looking, and which cheques are theirs ------------------------------------------------
  // A connected wallet is the visitor in every role; otherwise this tab's demo accounts are.
  const own = c.wallet?.address;
  const me = own ? { payer: own, holder: own, saver: own } : c.demo ? { payer: c.demo.address("payer"), holder: c.demo.address("receiver"), saver: c.demo.address("saver") } : undefined;
  const names: Record<string, string> = c.demo ? { [c.demo.address("payer")]: t("names.payer"), [c.demo.address("receiver")]: t("names.receiver"), [c.demo.address("saver")]: t("names.saver") } : {};
  names[c.poolAddress] = t("names.pool");
  const nameOf = (a: string) => names[a] ?? shortId(a);
  const ds = net.daySeconds;
  const dueDayOf = (r: Row) => (r.writtenAt ? Math.round((Number(r.cheque.due) - r.writtenAt) / ds) : undefined);
  const isOpen = (r: Row) => r.cheque.status === Status.Open;
  const isDue = (r: Row) => isOpen(r) && Number(r.cheque.due) <= now;
  const all = c.recent ?? [];
  const forRole = (r: Row) => {
    if (!me) return true;
    switch (role) {
      case "holder":
        return r.cheque.holder === me.holder || r.payee === me.holder;
      case "payer":
        return r.cheque.payer === me.payer;
      case "saver":
      case "guardian":
        return r.cheque.holder === c.poolAddress || r.soldFor !== undefined;
    }
  };
  const mine = all.filter(forRole);
  // Nothing under this role, though there is under the other: say where to look.
  const otherRole = role === "holder" ? "payer" : "holder";
  const elsewhere = me && !mine.length && (role === "holder" || role === "payer") ? all.filter((r) => (role === "holder" ? r.cheque.payer === me.payer : r.cheque.holder === me.holder || r.payee === me.holder)).length : 0;

  // ---- links sent to a client that nobody has paid yet ---------------------------------------------
  const [asked, setAsked] = useState(loadAsked);
  const waiting = c.recent ? unanswered(asked, c.recent.map((r) => ({ payee: r.payee, amount: BigInt(r.cheque.amount), memo: r.cheque.memo, writtenAt: r.writtenAt }))) : asked;
  const keepAsked = (next: typeof asked) => {
    saveAsked(next);
    setAsked(next);
  };
  // A paid one leaves for good, so it can't come back once its cheque is too old to be listed.
  useEffect(() => {
    if (waiting.length < asked.length) keepAsked(waiting);
  }, [waiting.length, asked.length]);
  // A cheque the holder cashed early is paid to them, though the pool still waits for its date.
  const cashedByMe = (r: Row) => !!me && role === "holder" && r.payee === me.holder && r.soldFor !== undefined;
  const inOpen = (r: Row) => isOpen(r) && !cashedByMe(r);
  const inPaid = (r: Row) => r.cheque.status === Status.Settled || cashedByMe(r);
  const tabbed = mine.filter((r) => (tab === "open" ? inOpen(r) : tab === "paid" ? inPaid(r) : true));

  const chipOf = (r: Row): ChipKind =>
    inPaid(r)
      ? "paid"
      : r.cheque.status === Status.Released
        ? "returned"
        : me && role === "holder" && r.cheque.holder === me.holder && !isDue(r)
          ? "move"
          : r.cheque.holder === c.poolAddress
            ? "held"
            : "locked";
  const rows: ChequeListRow[] = tabbed.map((r) => {
    const due = dueDayOf(r);
    const other = me && role === "payer" ? r.payee : r.cheque.payer;
    return {
      id: r.cheque.id.toString(),
      counterparty: me && role === "payer" ? t("cheques.toFrom", { name: nameOf(other) }) : nameOf(other),
      sub: [r.cheque.memo, due !== undefined ? t("cheques.due", { n: due }) : ""].filter(Boolean).join(" · "),
      href: `/cheques/${r.cheque.id}`,
      units: cashedByMe(r) ? r.soldFor! : BigInt(r.cheque.amount),
      locked: inOpen(r) && !!r.writeTx,
      chip: chipOf(r),
      chipLabel: t(cashedByMe(r) ? "cheques.chip.early" : (`cheques.chip.${chipOf(r)}` as Key)),
    };
  });

  // ---- the stat sentence ---------------------------------------------------------------------------
  const sum = (list: Row[], f: (r: Row) => bigint) => list.reduce((a, r) => a + f(r), 0n);
  let stat: { text?: string; figures: Record<string, { units: bigint; lock?: boolean } | string> } = { figures: {} };
  if (c.recent) {
    if (!me) {
      stat = { text: t("cheques.stat.anon"), figures: { n: String(all.length), locked: { units: sum(all.filter(isOpen), (r) => BigInt(r.cheque.amount)), lock: true } } };
    } else if (role === "holder") {
      const paidToMe = sum(all.filter((r) => r.payee === me.holder), (r) => (r.soldFor !== undefined ? r.soldFor : r.cheque.status === Status.Settled ? BigInt(r.cheque.amount) : 0n));
      const locked = sum(all.filter((r) => isOpen(r) && r.cheque.holder === me.holder), (r) => BigInt(r.cheque.amount));
      stat =
        locked === 0n
          ? { text: t("cheques.stat.holderNone"), figures: { name: nameOf(me.holder), paid: { units: paidToMe } } }
          : c.worth === undefined
            ? { figures: {} }
            : { text: t("cheques.stat.holder"), figures: { name: nameOf(me.holder), locked: { units: locked, lock: true }, worth: { units: c.worth }, paid: { units: paidToMe } } };
    } else if (role === "payer") {
      stat = {
        text: t("cheques.stat.payer"),
        figures: {
          name: nameOf(me.payer),
          locked: { units: sum(all.filter((r) => isOpen(r) && r.cheque.payer === me.payer), (r) => BigInt(r.cheque.amount)), lock: true },
          paid: { units: sum(all.filter((r) => r.cheque.status === Status.Settled && r.cheque.payer === me.payer), (r) => BigInt(r.cheque.amount)) },
        },
      };
    } else if (c.pool) {
      const cash = BigInt(c.pool.cash);
      stat =
        role === "saver"
          ? { text: t("cheques.stat.saver"), figures: { cash: { units: cash }, inCheques: { units: BigInt(c.pool.cost) + BigInt(c.pool.accrued), lock: true } } }
          : { text: t("cheques.stat.guardian"), figures: { cash: { units: cash }, parked: { units: BigInt(c.pool.venue_value) } } };
    }
  }

  const noHistory = (
    <Notice kind="failed" title={t("notice.failed")} action={<Button kind="quiet" onClick={c.refresh}>{t("cheques.retry")}</Button>}>
      {t("cheques.failed")}
    </Notice>
  );

  // ---- one cheque's own page -----------------------------------------------------------------------
  if (selectedId) {
    const head = (
      <div className="pd-chq__back">
        <a
          href="/cheques"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            select(undefined);
          }}
        >
          <span aria-hidden="true">← </span>
          {t(me ? "cheques.title" : "cheques.recent")}
        </a>
        <LiveLine live={synced && !!c.recent} text={c.recent ? t("app.live", { s: ds }) : t("app.reading")} />
      </div>
    );
    if (c.selected && !c.notFound)
      return <ChequePage key={selectedId} head={<>{head}{!c.recent && noHistory}</>} history={!!c.recent} row={c.selected} now={now} names={nameOf} dueDayOf={dueDayOf} refresh={c.refresh} demo={c.demo} wallet={c.wallet} />;
    return (
      <AppFrame page="cheques">
        {head}
        {c.notFound ? (
          <div className="pd-chq__missing">
            <h1 className="pd-chq__headline">{t("cheques.notFound", { id: selectedId })}</h1>
            <Id value={net.contracts.cheque} kind="contract" copy={false} />
          </div>
        ) : c.failed ? (
          noHistory
        ) : (
          <p className="pd-chq__reading">{t("cheques.reading")}</p>
        )}
      </AppFrame>
    );
  }

  // ---- the side panel: who you are here, and the money that moved --------------------------------
  const paidList = mine.flatMap((r) => paymentsOf(r)).filter((p) => (!me ? p.kind !== "locked" : role === "holder" ? p.kind !== "locked" && p.kind !== "returned" && p.who === me.holder : role === "payer" ? true : p.who === c.poolAddress || p.kind === "early"));
  const drawer = (
    <div className="pd-chq__remit">
      <p>{t(`cheques.drawer.remit.${me ? role : "anon"}` as Key)}</p>
      {!me ? (
        <Button href="/try" arrow block>
          {t("app.run")}
        </Button>
      ) : role === "guardian" ? (
        <Button kind="outline" href={role === "guardian" ? "/pool#agent" : "/pool"} block>
          {t("cheques.drawer.pool")}
        </Button>
      ) : null}
      {c.recent && <Payments list={paidList.slice(0, 8)} names={nameOf} numbered />}
    </div>
  );

  return (
    <AppFrame
      page="cheques"
      role={me ? role : undefined}
      onRole={
        me
          ? (r) => {
              setRole(r);
              setTab("open");
            }
          : undefined
      }
      drawer={drawer}
      drawerLabel={t("cheques.payments.title")}
      inline
    >
      <LiveLine live={synced && !!c.recent} text={c.recent ? t("app.live", { s: ds }) : t("app.reading")} />
      <StatSentence text={stat.text} figures={stat.figures} reading={t("cheques.stat.reading")} />
      {c.wallet && role !== "guardian" && (
        <div className="pd-chq__start">
          <Button size="md" href="/write?from=northwind" arrow>
            {t("cheques.getPaid")}
          </Button>
          <Button kind="outline" size="md" href="/write" arrow>
            {t("write.title")}
          </Button>
          <Button kind="outline" size="md" href="/request" arrow>
            {t("request.title")}
          </Button>
        </div>
      )}
      {role === "holder" && waiting.length > 0 && <AskedList asked={waiting} me={me?.holder} names={nameOf} onRemove={(a) => keepAsked(asked.filter((x) => x !== a))} />}
      <ChequeList
        title={me ? t("cheques.title") : t("cheques.recent")}
        tabs={[
          { id: "open", label: t("cheques.tabs.open"), count: mine.filter(inOpen).length },
          { id: "paid", label: t("cheques.tabs.paid"), count: mine.filter(inPaid).length },
          { id: "all", label: t("cheques.tabs.all"), count: mine.length },
        ]}
        tab={tab}
        onTab={setTab}
        rows={rows}
        onOpen={select}
        empty={
          mine.length
            ? t("cheques.emptyTab")
            : c.looking
              ? t("cheques.looking")
              : elsewhere
                ? t("cheques.elsewhere", { n: elsewhere, role: t(`app.roles.${otherRole}`) })
                : t("cheques.empty")
        }
        note={mine.length > 0 && c.looking ? t("cheques.looking") : undefined}
        status={
          c.failed && !c.recent ? (
            noHistory
          ) : !c.recent ? (
            t("cheques.reading")
          ) : undefined
        }
      />
      {!c.wallet && c.session.receipts?.length ? (
        <StoryLog
          title={t("try.story")}
          rows={storyRows(c.session, t, fig, c.session.cheque?.days ?? 30, t("names.receiver"))}
          filter={storyFilter(t)}
          empty={t("story.empty")}
          attempt={t("story.attempt")}
          showAll={(n) => t("story.showAll", { n })}
          showFewer={t("story.showFewer")}
        />
      ) : null}
    </AppFrame>
  );
}
