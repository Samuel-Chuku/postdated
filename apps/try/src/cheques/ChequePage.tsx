// /cheques/:id: one cheque's own page and its shareable link. It opens with what happened, or with what the
// visitor can do next, with the controls. The side panel tracks it: the cheque, its steps and its payments.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { PostdatedError, Status, priceAt, type Signer } from "@postdated/sdk";
import { AppFrame } from "../app/AppFrame.tsx";
import { walletError } from "../app/WalletStrip.tsx";
import { Breakdown } from "../ui/Breakdown.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque, type ChequeProps } from "../ui/Cheque.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { LifeTrack, type LifeStep } from "../ui/LifeTrack.tsx";
import { MaturityRail } from "../ui/MaturityRail.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import { walletMoved } from "../lib/wallet.ts";
import { Payments, paymentsOf } from "./Payments.tsx";
import type { Row, useCheques } from "./useCheques.ts";

/** How often a due cheque is read again until it is settled. */
const SETTLE_WATCH_MS = 8_000;

/** A quote is checked at the last ledger's time, up to this long ago, so the live price is worked out for then. */
const LEDGER_LAG_S = 6;

/** What this page's own transaction changed, shown at once: the next read of testnet brings the same. */
interface Change {
  holder?: string;
  status?: Status;
  soldFor?: bigint;
  cashTx?: string;
  closeTx?: string;
}

const withChange = (row: Row, c: Change): Row => ({
  ...row,
  cheque: { ...row.cheque, holder: c.holder ?? row.cheque.holder, status: row.cheque.status === Status.Open ? (c.status ?? Status.Open) : row.cheque.status },
  soldFor: row.soldFor ?? c.soldFor,
  cashTx: row.cashTx ?? c.cashTx,
  closeTx: row.closeTx ?? c.closeTx,
});

export function ChequePage({ head, history, row: read, now, names, dueDayOf, refresh, demo, wallet }: {
  /** The way back to the list, above everything. */
  head: ReactNode;
  /** False while testnet hasn't returned its history: the cheque shows without its transactions. */
  history: boolean;
  row: Row;
  now: number;
  names: (a: string) => string;
  dueDayOf: (r: Row) => number | undefined;
  refresh: () => void;
  demo?: ReturnType<typeof useCheques>["demo"];
  wallet?: ReturnType<typeof useCheques>["wallet"];
}) {
  const { t, duration } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const [change, setChange] = useState<Change>({});
  const row = withChange(read, change);
  const ch = row.cheque;
  const id = ch.id.toString();
  const pool = net.contracts.pool;
  const face = BigInt(ch.amount);
  const due = dueDayOf(row);
  const open = ch.status === Status.Open;
  const isDue = open && Number(ch.due) <= now;
  const inPool = open && ch.holder === pool;
  // Who it was written to, and whether that is the visitor's own wallet.
  const payee = row.payee || ch.holder;
  const yours = !!wallet && payee === wallet.address;
  const cashed = row.soldFor !== undefined;
  const state: ChequeProps["state"] = ch.status === Status.Settled ? "paid" : ch.status === Status.Released ? "returned" : inPool ? "held" : "locked";
  const early = cashed || inPool;
  const done = open ? (early ? 3 : 2) : 4;

  // Whoever holds it signs: the wallet, or this tab's Ada. Anyone can settle.
  const holder: Signer | undefined = wallet?.address === ch.holder ? wallet.signer : demo?.address("receiver") === ch.holder ? demo.keys.receiver : undefined;
  const settler: Signer | undefined = wallet?.signer ?? demo?.keys.payer;
  const canChoose = open && !isDue && !!holder;
  // The visitor holds the wallet, but this tab's demo key acts for Ada.
  const acting = !!holder && holder !== wallet?.signer;
  const youWrote = !!wallet && ch.payer === wallet.address;
  const steps: LifeStep[] = [
    { label: t("cheques.drawer.track.written"), state: "done" },
    { label: t("cheques.drawer.track.locked"), state: "done" },
    early
      ? { label: t("cheques.drawer.track.cashed"), state: "done" }
      : open
        ? { label: t("cheques.drawer.track.cash"), state: canChoose ? "move" : "todo" }
        : { label: t("cheques.drawer.track.waited"), state: "skipped" },
    ch.status === Status.Settled
      ? { label: t("cheques.drawer.track.settled"), state: "done" }
      : ch.status === Status.Released
        ? { label: t("cheques.drawer.track.returned"), state: "done" }
        : { label: t("cheques.drawer.track.settles"), state: "todo" },
  ];

  const [quote, setQuote] = useState<{ price: bigint; fee: bigint; face: bigint } | undefined>();
  const [rateBps, setRateBps] = useState<number | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const [err, setErr] = useState<{ what: string; message: string } | undefined>();
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    pd.poolRateBps().then(setRateBps).catch(() => undefined);
  }, []);
  useEffect(() => {
    setQuote(undefined);
    if (!canChoose) return;
    let live = true;
    pd.quote(ch.id).then((q) => live && setQuote(q)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, canChoose]);

  // The price rises every second. Between reads it is worked out here with the contract's own formula, never above what
  // the contract would pay.
  const left = Math.max(0, Number(ch.due) - now);
  const live = (from: { price: bigint; fee: bigint; face: bigint }) => {
    if (rateBps === undefined) return from;
    const at = priceAt(from.face, left + LEDGER_LAG_S, rateBps, net.daySeconds);
    if (at <= from.price || from.face === from.price) return from;
    return { face: from.face, price: at, fee: ((from.face - at) * from.fee) / (from.face - from.price) };
  };
  const worth = quote ? live(quote).price : rateBps === undefined ? undefined : priceAt(face, left + LEDGER_LAG_S, rateBps, net.daySeconds);
  const q = quote && live(quote);
  const today = due === undefined ? undefined : Math.max(0, Math.min(due, due - Math.ceil(left / net.daySeconds)));

  // After the visitor's own transaction, the outcome at the top is what they need to see.
  const top = useRef<HTMLHeadingElement>(null);
  const act = async (what: string, f: () => Promise<Change>) => {
    setBusy(what);
    setErr(undefined);
    try {
      const c = await f();
      setChange((p) => ({ ...p, ...c }));
      if (wallet) walletMoved();
      else refresh();
      top.current?.focus({ preventScroll: true });
      top.current?.scrollIntoView({ block: "center" });
    } catch (e) {
      const name = e instanceof PostdatedError ? e.errorName : undefined;
      setErr({ what, message: name === "TooCloseToDue" ? t("cheques.page.tooClose") : (walletError(t, name) ?? (e instanceof Error ? e.message : String(e))) });
    } finally {
      setBusy(undefined);
      setConfirm(false);
    }
  };

  // Once due, it is settled automatically within a minute or two: watch for that, so the page says so by itself.
  useEffect(() => {
    if (!isDue) return;
    const timer = setInterval(() => {
      pd.getCheque(ch.id).then((c) => c.status !== Status.Open && refresh()).catch(() => undefined);
    }, SETTLE_WATCH_MS);
    return () => clearInterval(timer);
  }, [id, isDue]);

  // ---- what happened, or what comes next -----------------------------------------------------------
  const name = names(payee);
  const paid = cashed || ch.status === Status.Settled;
  const got = fig(row.soldFor ?? face);
  const v = { amount: paid ? got : fig(face), face: fig(face), name, due: due ?? "" };
  const title = paid
    ? t(yours ? "cheques.page.youPaid" : "cheques.page.paid", v)
    : ch.status === Status.Released
      ? t("cheques.page.returned")
      : isDue
        ? t(yours ? "cheques.page.youDue" : "cheques.page.due", v)
        : t(yours ? "cheques.page.youLocked" : "cheques.page.locked", v);
  const text = cashed
    ? `${t(yours ? "cheques.page.youEarly" : "cheques.page.early", v)} ${t(ch.status === Status.Settled ? "cheques.page.poolPaid" : "cheques.page.poolWaits", v)}`
    : ch.status === Status.Settled
      ? t("cheques.drawer.sentence.paid")
      : ch.status === Status.Released
        ? t("cheques.drawer.sentence.returned")
        : inPool
          ? t("cheques.drawer.sentence.held", v)
          : isDue
            ? t("cheques.page.dueText")
            : canChoose
              ? t(yours ? "cheques.page.choose" : "cheques.page.chooseFor", v)
              : t("cheques.drawer.sentence.open", v);
  const payTx = cashed ? row.cashTx : ch.status === Status.Settled ? row.closeTx : undefined;

  const [balance, setBalance] = useState<bigint | undefined>();
  const mine = yours && paid ? wallet?.address : undefined;
  useEffect(() => {
    if (!mine) return;
    let live = true;
    pd.usdcBalance(mine).then((b) => live && setBalance(b)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mine, change]);

  // Each failure shows under the button that caused it.
  const failed = (what: string) => err?.what === what && <Notice kind="failed" title={t("notice.failed")}>{err.message}</Notice>;

  const settleButton = (kind: "primary" | "outline") =>
    settler ? (
      <Button kind={kind} busy={busy === "settle"} busyLabel={t("cheques.drawer.busy")} onClick={() => act("settle", async () => ({ status: Status.Settled, closeTx: (await pd.settle(settler, ch.id)).hash }))}>
        {t("cheques.drawer.settle")}
      </Button>
    ) : (
      <Button kind="outline" href="/try" arrow>
        {t("app.run")}
      </Button>
    );

  const panel = (
    <div className="pd-chq__sel">
      <div className="pd-chq__titlerow">
        <h2 className="pd-chq__drawertitle">{t("cheques.drawer.title", { id })}</h2>
        <span className="pd-chq__steps">{t("cheques.drawer.steps", { n: done })}</span>
      </div>
      <Cheque
        state={state}
        number={id}
        payee={name}
        payer={names(ch.payer)}
        payerId={ch.payer}
        amount={face}
        memo={ch.memo}
        dueDay={due ?? 0}
        contractId={net.contracts.cheque}
        writeTx={row.writeTx}
        closeTx={row.closeTx}
        soldFor={row.soldFor}
      />
      <LifeTrack steps={steps} caption={t("cheques.drawer.steps", { n: done })} />
      <dl className="pd-chq__people">
        <Person label={t("cheques.drawer.facts.payer")} address={ch.payer} name={names(ch.payer)} />
        <ArrowRight className="pd-chq__peoplearrow" size={18} strokeWidth={1.75} aria-hidden="true" />
        <Person label={t(open ? "cheques.drawer.facts.holder" : ch.status === Status.Settled ? "cheques.drawer.facts.paidTo" : "cheques.drawer.facts.lastHolder")} address={ch.holder} name={names(ch.holder)} />
      </dl>
      <Payments list={paymentsOf(row)} names={names} />
      {history && !row.writeTx && <p className="pd-chq__note">{t("cheques.drawer.older")}</p>}
    </div>
  );

  return (
    <AppFrame page="cheques" inline drawer={panel} drawerLabel={t("cheques.drawer.title", { id })}>
      {head}
      <div className="pd-chq__lead">
        <div className={`pd-chq__outcome${paid ? " is-paid" : ""}`}>
          <p className="pd-chq__eyebrow">{t("cheques.drawer.title", { id })}</p>
          <h1 className="pd-chq__headline" ref={top} tabIndex={-1}>{title}</h1>
          <p className="pd-chq__sentence">{text}</p>
          {open && youWrote && <p className="pd-chq__sentence">{t("cheques.page.youWrote", v)}</p>}
          {canChoose && acting && <p className="pd-chq__acting">{t("cheques.page.acting", v)}</p>}
          {mine && balance !== undefined && <p className="pd-chq__sentence">{t("wallet.balance", { amount: fig(balance) })}</p>}
          {payTx && (
            <p className="pd-chq__sentence">
              {t("cheques.page.payment")} <Id value={payTx} kind="tx" copy={false} />
            </p>
          )}
        </div>

        {open && !isDue && due !== undefined && today !== undefined && (
          <MaturityRail
            day={due - left / net.daySeconds}
            term={due}
            // The pool holds it once it's cashed, and with a quote below, the value is there.
            value={inPool || canChoose ? undefined : worth}
            label={t("rail.label")}
            todayLabel={`${t("rail.today", { day: today })} · ${t("rail.left", { time: duration(left) })}`}
            worthLabel={t("rail.worth", { amount: "{amount}" })}
            startLabel={t("shell.day", { n: 0 })}
            dueLabel={t("rail.face", { n: due })}
          />
        )}

        {canChoose && holder && (
          <div className="pd-chq__ways">
            <section className="pd-chq__way" aria-labelledby="pd-way-now">
              <h2 className="pd-chq__waytitle" id="pd-way-now">{t(yours ? "cheques.page.today" : "cheques.page.todayFor", v)}</h2>
              {q ? (
                <Breakdown
                  big
                  label={t("quote.label")}
                  rows={[
                    { label: t("quote.face", { day: due ?? "" }), units: q.face },
                    { label: t("quote.discount", { days: Math.max(0, Math.round((Number(ch.due) - now) / net.daySeconds)), rate: rateBps !== undefined ? `${(rateBps / 100).toFixed(2).replace(".", ui.decimal)}%` : "…" }), units: -(q.face - q.price) },
                  ]}
                  total={{ label: yours ? t("quote.receive") : t("cheques.page.receives", v), units: q.price }}
                  note={t("quote.note", { keep: fig(q.face - q.price - q.fee), fee: fig(q.fee) })}
                />
              ) : (
                <p className="pd-chq__note">{t("quote.reading", { id })}</p>
              )}
              <Button block busy={busy === "cash"} busyLabel={t("cheques.drawer.busy")} onClick={() => act("cash", async () => {
                const r = await pd.cashNow(holder, ch.id, (await pd.quote(ch.id)).price);
                return { holder: pool, soldFor: r.value, cashTx: r.hash };
              })}>
                {t("cheques.drawer.cash")}
              </Button>
              {failed("cash")}
            </section>
            <section className="pd-chq__way" aria-labelledby="pd-way-wait">
              <h2 className="pd-chq__waytitle" id="pd-way-wait">{t("cheques.page.wait")}</h2>
              <p className="pd-chq__sentence">{t(yours ? "cheques.page.waitText" : "cheques.page.waitTextFor", { ...v, time: duration(Math.max(0, Number(ch.due) - now)) })}</p>
            </section>
            {confirm ? (
              <p className="pd-chq__confirm">
                {t("cheques.drawer.retConfirm", { amount: fig(face) })}{" "}
                <Button kind="quiet" busy={busy === "ret"} busyLabel={t("cheques.drawer.busy")} onClick={() => act("ret", async () => ({ status: Status.Released, closeTx: (await pd.release(holder, ch.id)).hash }))}>
                  {t("cheques.drawer.retYes")}
                </Button>{" "}
                <Button kind="quiet" onClick={() => setConfirm(false)}>
                  {t("cheques.drawer.keep")}
                </Button>
              </p>
            ) : (
              <p className="pd-chq__confirm">
                <Button kind="quiet" onClick={() => setConfirm(true)}>
                  {t("cheques.drawer.ret")}
                </Button>
              </p>
            )}
            {failed("ret")}
          </div>
        )}
        {isDue && !inPool && <div className="pd-chq__actions">{settleButton("primary")}{failed("settle")}</div>}
        {isDue && inPool && (
          <div className="pd-chq__way">
            <h2 className="pd-chq__waytitle">{t("cheques.page.poolDue")}</h2>
            <p className="pd-chq__sentence">{t("cheques.page.poolDueText", v)}</p>
            {settleButton("outline")}
            {failed("settle")}
          </div>
        )}
      </div>
    </AppFrame>
  );
}

/** One side of the cheque: what they are to it, their name if it has one, and their account. */
function Person({ label, address, name }: { label: string; address: string; name: string }) {
  return (
    <div className="pd-chq__person">
      <dt>{label}</dt>
      <dd>
        {name !== shortId(address) && <span className="pd-chq__personname" title={name}>{name}</span>}
        <Id value={address} kind={address.startsWith("C") ? "contract" : "account"} copy={false} />
      </dd>
    </div>
  );
}
