// /cheques and /cheques/:id (S1): the app bar, a main column (live line, stat sentence, cheque list, the
// story so far) and the drawer with the selected cheque. /cheques/:id is each cheque's shareable link.
import { useEffect, useState, type ReactNode } from "react";
import { Status } from "@postdated/sdk";
import { AppBar, LiveLine, type AppRole } from "../ui/AppBar.tsx";
import { Breakdown } from "../ui/Breakdown.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque, type ChequeProps } from "../ui/Cheque.tsx";
import { ChequeList, type ChequeListRow, type ChipKind } from "../ui/ChequeList.tsx";
import { Drawer } from "../ui/Drawer.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { LifeTrack } from "../ui/LifeTrack.tsx";
import { Notice } from "../ui/Notice.tsx";
import { LanguagePicker } from "../ui/Shell.tsx";
import { StatSentence } from "../ui/StatSentence.tsx";
import { StoryLog } from "../ui/StoryLog.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { LANGS, useI18n, type Key } from "../i18n/index.tsx";
import { useChainNow } from "../lib/hooks.ts";
import { net, pd } from "../lib/net.ts";
import { storyRows } from "../try/story.ts";
import { useCheques, type Row } from "./useCheques.ts";
import "./cheques.css";

const idFromPath = () => /^\/cheques\/(\d+)\/?$/.exec(location.pathname)?.[1];

export function ChequesPage() {
  const { t, lang, setLang } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const { now, synced } = useChainNow();
  const [selectedId, setSelectedId] = useState<string | undefined>(idFromPath);
  const c = useCheques(selectedId);
  const hasSession = !!c.demo;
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
  };

  // ---- who is looking, and which cheques are theirs ------------------------------------------------
  const me = c.demo ? { payer: c.demo.address("payer"), holder: c.demo.address("receiver"), saver: c.demo.address("saver") } : undefined;
  const names: Record<string, string> = me ? { [me.payer]: t("names.payer"), [me.holder]: t("names.receiver"), [me.saver]: t("names.saver") } : {};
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
  const tabbed = mine.filter((r) => (tab === "open" ? isOpen(r) : tab === "paid" ? r.cheque.status === Status.Settled : true));

  const chipOf = (r: Row): ChipKind =>
    r.cheque.status === Status.Settled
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
      units: BigInt(r.cheque.amount),
      locked: isOpen(r) && !!r.writeTx,
      chip: chipOf(r),
      chipLabel: t(`cheques.chip.${chipOf(r)}` as Key),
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
          ? { text: t("cheques.stat.holderNone"), figures: { name: t("names.receiver"), paid: { units: paidToMe } } }
          : c.worth === undefined
            ? { figures: {} }
            : { text: t("cheques.stat.holder"), figures: { name: t("names.receiver"), locked: { units: locked, lock: true }, worth: { units: c.worth }, paid: { units: paidToMe } } };
    } else if (role === "payer") {
      stat = {
        text: t("cheques.stat.payer"),
        figures: {
          name: t("names.payer"),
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

  // ---- the drawer ----------------------------------------------------------------------------------
  const sel = c.selected;
  const roleLabel = (r: AppRole) => t(`app.roles.${r}` as Key);
  const drawer: ReactNode = c.notFound ? (
    <div className="pd-chq__missing">
      <h2 className="pd-chq__drawertitle">{t("cheques.notFound", { id: selectedId ?? "" })}</h2>
      <Id value={net.contracts.cheque} kind="contract" copy={false} />
      <Button kind="outline" size="md" onClick={() => select(undefined)}>
        {t("cheques.latest")}
      </Button>
    </div>
  ) : sel ? (
    <SelectedCheque row={sel} me={me} role={role} now={now} names={nameOf} dueDayOf={dueDayOf} refresh={c.refresh} demo={c.demo} />
  ) : selectedId ? (
    <p className="pd-chq__reading">{t("cheques.reading")}</p>
  ) : (
    <div className="pd-chq__remit">
      <p>{t(`cheques.drawer.remit.${me ? role : "anon"}` as Key)}</p>
      {!me ? (
        <Button href="/try" arrow block>
          {t("app.run")}
        </Button>
      ) : role === "guardian" ? (
        <Button kind="outline" href="/pool" block>
          {t("cheques.drawer.pool")}
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className="pd-chq">
      <AppBar
        home={t("shell.home")}
        env={t("app.env")}
        run={t("app.run")}
        role={me ? role : undefined}
        roles={me ? (["payer", "holder", "saver", "guardian"] as AppRole[]).map((id) => ({ id, label: roleLabel(id) })) : undefined}
        roleLabel={t("app.viewAs")}
        onRole={(r) => {
          setRole(r);
          setTab("open");
        }}
        language={<LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />}
      />
      <div className="pd-chq__layout">
        <main className="pd-chq__main">
          <LiveLine live={synced && !!c.recent} text={c.recent ? t("app.live", { s: ds }) : t("app.reading")} />
          <StatSentence text={stat.text} figures={stat.figures} reading={t("cheques.stat.reading")} />
          <ChequeList
            title={me ? t("cheques.title") : t("cheques.recent")}
            tabs={[
              { id: "open", label: t("cheques.tabs.open"), count: mine.filter(isOpen).length },
              { id: "paid", label: t("cheques.tabs.paid"), count: mine.filter((r) => r.cheque.status === Status.Settled).length },
              { id: "all", label: t("cheques.tabs.all"), count: mine.length },
            ]}
            tab={tab}
            onTab={setTab}
            rows={rows}
            selected={selectedId}
            onSelect={(id) => select(id)}
            empty={t("cheques.empty")}
            status={
              c.failed && !c.recent ? (
                <Notice kind="failed" title={t("notice.failed")} action={<Button kind="quiet" onClick={c.refresh}>{t("cheques.retry")}</Button>}>
                  {t("cheques.failed")}
                </Notice>
              ) : !c.recent ? (
                t("cheques.reading")
              ) : undefined
            }
          />
          {c.session.receipts?.length ? (
            <StoryLog
              title={t("try.story")}
              rows={storyRows(c.session, t, fig, c.session.cheque?.days ?? 30, t("names.receiver"))}
              empty={t("story.empty")}
              attempt={t("story.attempt")}
              showAll={(n) => t("story.showAll", { n })}
              showFewer={t("story.showFewer")}
            />
          ) : null}
        </main>
        <Drawer open={!!selectedId} onClose={() => select(undefined)} closeLabel={t("cheques.drawer.close")} label={selectedId ? t("cheques.drawer.title", { id: selectedId }) : t("cheques.title")}>
          {drawer}
        </Drawer>
      </div>
    </div>
  );
}

/** The drawer's content for one cheque: the compact cheque, its life track, the facts, and what's possible. */
function SelectedCheque({ row, me, role, now, names, dueDayOf, refresh, demo }: {
  row: Row;
  me?: { payer: string; holder: string; saver: string };
  role: AppRole;
  now: number;
  names: (a: string) => string;
  dueDayOf: (r: Row) => number | undefined;
  refresh: () => void;
  demo?: ReturnType<typeof useCheques>["demo"];
}) {
  const { t } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const ch = row.cheque;
  const id = ch.id.toString();
  const open = ch.status === Status.Open;
  const pool = net.contracts.pool;
  const due = dueDayOf(row);
  const isDueNow = open && Number(ch.due) <= now;
  const heldByPool = open && ch.holder === pool;
  const amount = BigInt(ch.amount);
  const state: ChequeProps["state"] = ch.status === Status.Settled ? "paid" : ch.status === Status.Released ? "returned" : heldByPool ? "held" : "locked";
  const cashed = row.soldFor !== undefined || heldByPool;
  const done = 2 + (cashed ? 1 : 0) + (ch.status !== Status.Open ? 1 : 0);
  const myMove = !!me && role === "holder" && open && ch.holder === me.holder && !isDueNow;
  const sentence =
    ch.status === Status.Settled
      ? t("cheques.drawer.sentence.paid")
      : ch.status === Status.Released
        ? t("cheques.drawer.sentence.returned")
        : isDueNow
          ? t("cheques.drawer.sentence.due")
          : heldByPool
            ? t("cheques.drawer.sentence.held", { due: due ?? "" })
            : t("cheques.drawer.sentence.open", { due: due ?? "" });

  // Actions: Cash now and Return for the holder; Settle for anyone once due. Signed with this tab's keys.
  const [quote, setQuote] = useState<{ price: bigint; fee: bigint; face: bigint } | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const [err, setErr] = useState<string | undefined>();
  const [confirm, setConfirm] = useState(false);
  const [rateBps, setRateBps] = useState<number | undefined>();
  useEffect(() => {
    pd.poolRateBps().then(setRateBps).catch(() => undefined);
  }, []);
  useEffect(() => {
    setQuote(undefined);
    setErr(undefined);
    setConfirm(false);
    if (!myMove) return;
    pd.quote(ch.id).then(setQuote).catch(() => undefined);
  }, [id, myMove, ch.id]);
  const act = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what);
    setErr(undefined);
    try {
      await f();
      refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
      setConfirm(false);
    }
  };

  return (
    <div className="pd-chq__sel">
      <div className="pd-chq__titlerow">
        <h2 className="pd-chq__drawertitle">{t("cheques.drawer.title", { id })}</h2>
        <span className="pd-chq__steps">{t("cheques.drawer.steps", { n: done })}</span>
      </div>
      <Cheque
        state={state}
        number={id}
        payee={names(row.payee || ch.holder)}
        payer={names(ch.payer)}
        payerId={ch.payer}
        amount={amount}
        memo={ch.memo}
        dueDay={due ?? 0}
        contractId={net.contracts.cheque}
        writeTx={row.writeTx}
        closeTx={row.closeTx}
        soldFor={row.soldFor}
      />
      <LifeTrack
        labels={[t("cheques.drawer.track.written"), t("cheques.drawer.track.locked"), t("cheques.drawer.track.cash"), t("cheques.drawer.track.settles")]}
        done={done}
        move={myMove ? 2 : undefined}
        caption={t("cheques.drawer.steps", { n: done })}
        showCaption={false}
      />
      <dl className="pd-chq__facts">
        <Fact label={t("cheques.drawer.facts.payer")} value={<Id value={ch.payer} kind="account" />} />
        <Fact label={t("cheques.drawer.facts.holder")} value={<Id value={ch.holder} kind={ch.holder.startsWith("C") ? "contract" : "account"} />} note={names(ch.holder)} />
        {due !== undefined && <Fact label={t("cheques.drawer.facts.due")} value={t("shell.day", { n: due })} note={t("cheque.demo")} />}
        {row.writeTx && <Fact label={t("cheques.drawer.facts.write")} value={<Id value={row.writeTx} kind="tx" />} />}
        {row.cashTx && <Fact label={t("cheques.drawer.facts.cash")} value={<Id value={row.cashTx} kind="tx" />} />}
        {row.closeTx && <Fact label={t("cheques.drawer.facts.close")} value={<Id value={row.closeTx} kind="tx" />} />}
        <Fact label={t("cheques.drawer.facts.contract")} value={<Id value={net.contracts.cheque} kind="contract" />} />
      </dl>
      {!row.writeTx && <p className="pd-chq__note">{t("cheques.drawer.older")}</p>}
      <p className="pd-chq__sentence">{sentence}</p>

      {myMove && quote && (
        <Breakdown
          big
          label={t("quote.label")}
          rows={[
            { label: t("quote.face", { day: due ?? "" }), units: quote.face },
            { label: t("quote.discount", { days: Math.max(0, Math.round((Number(ch.due) - now) / net.daySeconds)), rate: rateBps !== undefined ? `${(rateBps / 100).toFixed(2).replace(".", ui.decimal)}%` : "…" }), units: -(quote.face - quote.price) },
          ]}
          total={{ label: t("quote.receive"), units: quote.price }}
          note={t("quote.note", { keep: fig(quote.face - quote.price - quote.fee), fee: fig(quote.fee) })}
        />
      )}
      {err && <Notice kind="failed" title={t("notice.failed")}>{err}</Notice>}
      <div className="pd-chq__actions">
        {myMove && demo && (
          <>
            <Button block busy={busy === "cash"} busyLabel={t("cheques.drawer.busy")} onClick={() => act("cash", async () => pd.cashNow(demo.keys.receiver, ch.id, (await pd.quote(ch.id)).price))}>
              {t("cheques.drawer.cash")}
            </Button>
            {confirm ? (
              <p className="pd-chq__confirm">
                {t("cheques.drawer.retConfirm", { amount: fig(amount) })}{" "}
                <Button kind="quiet" onClick={() => act("ret", () => pd.release(demo.keys.receiver, ch.id))}>
                  {t("cheques.drawer.retYes")}
                </Button>{" "}
                <Button kind="quiet" onClick={() => setConfirm(false)}>
                  {t("cheques.drawer.keep")}
                </Button>
              </p>
            ) : (
              <Button kind="outline" block busy={busy === "ret"} busyLabel={t("cheques.drawer.busy")} onClick={() => setConfirm(true)}>
                {t("cheques.drawer.ret")}
              </Button>
            )}
          </>
        )}
        {isDueNow && demo && (
          <Button block busy={busy === "settle"} busyLabel={t("cheques.drawer.busy")} onClick={() => act("settle", () => pd.settle(demo.keys.payer, ch.id))}>
            {t("cheques.drawer.settle")}
          </Button>
        )}
        {!demo && (
          <Button kind="outline" href="/try" arrow block>
            {t("app.run")}
          </Button>
        )}
      </div>
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: ReactNode; note?: string }) {
  return (
    <div className="pd-chq__fact">
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <span className="pd-chq__factnote">{note}</span>}
      </dd>
    </div>
  );
}
