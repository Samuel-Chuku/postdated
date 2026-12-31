// /request (S1): ask to be paid by cheque. The form makes a link that opens the Write page filled in for the payer.
// Nothing is signed or sent here; once the link exists, the page watches the chain for the cheque it asked for.
import { useEffect, useMemo, useState } from "react";
import { DemoAccounts, isAccountId, type RecentCheque, type SetupStep } from "@postdated/sdk";
import { AppFrame } from "../app/AppFrame.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque } from "../ui/Cheque.tsx";
import { AmountField, DayPicker, TextField } from "../ui/Fields.tsx";
import { shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { useI18n } from "../i18n/index.tsx";
import { payerReady, setUpDemo } from "../lib/demo-setup.ts";
import { net, pd } from "../lib/net.ts";
import { DAYS, MEMO_MAX, MIN_UNITS, cleanMemo, requestLink } from "@postdated/sdk/request";
import { loadSession } from "../lib/session.ts";
import { useWallet } from "../lib/wallet.ts";
import { rememberAsked } from "../lib/asked.ts";
import { CopyLink } from "./CopyLink.tsx";
import "./write.css";

/** How often to look for the cheque while the page is on screen. */
const WATCH_MS = 8000;
/** Cheques written just before the link was made aren't answers to it. */
const WATCH_LEDGERS = 720;

export function RequestPage() {
  const { t, parseMoney, duration } = useI18n();
  useEffect(() => {
    document.title = `${t("request.title")} · Postdated`;
  }, [t]);

  const [session, setSession] = useState(loadSession);
  const demo = useMemo(() => (session.secrets && payerReady(session) ? new DemoAccounts(pd, session.secrets) : undefined), [session]);
  const { wallet, rev } = useWallet();

  // ---- who gets paid -------------------------------------------------------------------------------
  const payees = [...(wallet ? (["wallet"] as const) : []), ...(demo ? (["ada"] as const) : []), "other" as const];
  const [pick, setPick] = useState<"wallet" | "ada" | "other" | undefined>();
  const to = pick && payees.some((k) => k === pick) ? pick : payees[0]!;
  const [other, setOther] = useState("");
  const typed = other.trim();
  const payee = to === "wallet" ? wallet?.address : to === "ada" ? demo?.address("receiver") : isAccountId(typed) ? typed : undefined;
  const [trust, setTrust] = useState<{ id: string; ok: boolean } | undefined>();
  useEffect(() => {
    if (!payee) return;
    let live = true;
    pd.canReceiveUsdc(payee)
      .then((ok) => live && setTrust({ id: payee, ok }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [payee, rev]);
  const noTrust = !!payee && trust?.id === payee && !trust.ok;
  const payeeProblem = to === "other" && typed !== "" && !payee ? t("write.problem.address") : noTrust ? t(to === "wallet" ? "write.problem.wallet" : "write.problem.trust") : undefined;

  // ---- how much, when and what for -----------------------------------------------------------------
  const [amountText, setAmountText] = useState("");
  // 90 days is 6 minutes on the demo clock: long enough for both people to act before the cheque falls due.
  const [days, setDays] = useState(90);
  const [memo, setMemo] = useState("");
  const units = parseMoney(amountText);
  const tooSmall = amountText !== "" && (units === undefined || units < MIN_UNITS);
  const link = payee && !payeeProblem && units && !tooSmall ? requestLink(location.origin, { to: payee, units, days, memo }) : undefined;

  // ---- making the demo accounts, for a visitor with no wallet --------------------------------------
  const [setup, setSetup] = useState<{ step?: SetupStep; failed?: boolean }>({});
  const setUp = async () => {
    setSetup({ step: "fund" });
    try {
      setSession(await setUpDemo((step) => setSetup({ step })));
      setPick("ada");
      setSetup({});
    } catch {
      setSetup({ failed: true });
    }
  };

  // ---- waiting for the cheque ----------------------------------------------------------------------
  // From the first copy, any cheque to this account newer than the ones it already had.
  const [watching, setWatching] = useState<string | undefined>();
  const [arrived, setArrived] = useState<RecentCheque | undefined>();
  useEffect(() => {
    if (!watching || arrived) return;
    let live = true;
    let known: Set<string> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      if (document.visibilityState === "visible") {
        try {
          const all = await pd.cheques.recent({ limit: 3, sinceLedgers: WATCH_LEDGERS, keep: { accounts: [watching] } });
          if (!live) return;
          const mine = all.filter((r) => r.payee === watching);
          const fresh = known && mine.find((r) => !known!.has(String(r.cheque.id)));
          known ??= new Set(mine.map((r) => String(r.cheque.id)));
          if (fresh) return setArrived(fresh);
        } catch {
          /* a slow answer from testnet: look again */
        }
      }
      if (live) timer = setTimeout(() => void look(), WATCH_MS);
    };
    void look();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [watching, arrived]);

  const gotId = arrived ? String(arrived.cheque.id) : undefined;
  const gotDays = arrived?.writtenAt ? Math.round((Number(arrived.cheque.due) - arrived.writtenAt) / net.daySeconds) : days;
  const payeeName = to === "ada" ? t("names.receiver") : payee ? shortId(payee) : t("write.someone");
  const drawer = (
    <div className="pd-write__drawer">
      <h2 className="pd-write__dtitle">{gotId ? t("cheques.drawer.title", { id: gotId }) : t("write.drawerTitle")}</h2>
      <Cheque
        state={arrived ? "locked" : "draft"}
        number={gotId}
        writeTx={arrived?.writeTx}
        payee={arrived && arrived.payee !== payee ? shortId(arrived.payee) : payeeName}
        payer={arrived ? shortId(arrived.cheque.payer) : t("request.client")}
        payerId={arrived?.cheque.payer}
        amount={arrived ? BigInt(arrived.cheque.amount) : units && !tooSmall ? units : 0n}
        memo={(arrived ? arrived.cheque.memo : memo.trim()) || undefined}
        dueDay={gotDays}
        contractId={net.contracts.cheque}
        linkNumber={!!arrived}
      />
      {!arrived && <p className="pd-write__hint">{t("request.draftHint")}</p>}
    </div>
  );

  return (
    <AppFrame page="write" drawer={drawer} drawerLabel={t("write.drawerTitle")} inline>
      <header className="pd-write__head">
        <h1 className="pd-write__title">{t("request.title")}</h1>
        <p className="pd-write__lede">{t("request.lede")}</p>
        <p className="pd-write__switch">
          <a href="/write">{t("request.toWrite")}</a>
        </p>
      </header>

      <div className="pd-write__form">
        {!wallet && !demo && (
          <Notice
            kind={setup.failed ? "failed" : "info"}
            title={t(setup.failed ? "notice.failed" : "request.noAccountTitle")}
            action={
              <Button size="md" busy={!!setup.step} busyLabel={t("steps.accounts.busy")} onClick={() => void setUp()}>
                {t("write.setUp")}
              </Button>
            }
          >
            {t(setup.failed ? "write.setUpFailed" : "request.noAccount")}
          </Notice>
        )}
        <fieldset className="pd-write__payee">
          {payees.length > 1 && <legend className="pd-input__label">{t("request.payee")}</legend>}
          {payees.length > 1 && (
            <div className="pd-days" role="radiogroup" aria-label={t("request.payee")}>
              {payees.map((k) => (
                <button key={k} type="button" role="radio" aria-checked={to === k} className={`pd-days__seg${to === k ? " is-on" : ""}`} onClick={() => setPick(k)}>
                  {k === "ada" ? t("write.toAda") : k === "wallet" ? t("wallet.mine") : t("write.toOther")}
                </button>
              ))}
            </div>
          )}
          {to === "other" ? (
            <TextField label={t("request.address")} value={other} onChange={setOther} placeholder="G…" mono problem={payeeProblem} help={t("write.addressHelp")} />
          ) : (
            <span className={`pd-input__help${payeeProblem ? " is-problem" : ""}`}>{payeeProblem ?? t(to === "wallet" ? "request.walletHelp" : "request.adaHelp")}</span>
          )}
        </fieldset>
        <AmountField label={t("write.amount")} value={amountText} onChange={setAmountText} placeholder={t("write.amountHint")} problem={tooSmall ? t("write.problem.min") : undefined} />
        <DayPicker label={t("write.days")} days={DAYS} value={days} onChange={setDays} help={t("request.daysHelp", { n: days, time: duration(days * net.daySeconds) })} />
        <TextField label={t("write.memo")} value={memo} onChange={(v) => setMemo(cleanMemo(v))} placeholder={t("write.memoPlaceholder")} max={MEMO_MAX} />

        <div className="pd-write__link">
          <p className="pd-input__label">{t("request.link")}</p>
          {link ? <CopyLink href={link} onCopy={() => {
                rememberAsked(link);
                setArrived(undefined);
                setWatching(payee);
              }} /> : <p className="pd-write__hint">{t("request.linkHint")}</p>}
          {link && <p className="pd-write__hint">{t("request.linkHelp")}</p>}
        </div>
        {arrived ? (
          <Notice
            kind="info"
            title={t("request.arrivedTitle", { id: gotId! })}
            action={
              <Button size="md" href={`/cheques/${gotId}`} arrow>
                {t("write.open")}
              </Button>
            }
          >
            {t("request.arrived")}
          </Notice>
        ) : (
          watching && (
            <Notice kind="pending" title={t("request.waitingTitle")}>
              {t("request.waiting")} <a href="/cheques">{t("request.kept")}</a>
            </Notice>
          )
        )}
      </div>
    </AppFrame>
  );
}
