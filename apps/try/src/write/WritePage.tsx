// /write (S1): write a cheque to anyone. The form is the main column; the drawer shows the cheque as a live
// Draft, then Pending, then Locked, and finally its permanent link. Signed by the connected wallet or this tab's payer key.
import { useEffect, useMemo, useState } from "react";
import { DemoAccounts, PostdatedError, isAccountId, type SetupStep, type Signer } from "@postdated/sdk";
import { AppFrame } from "../app/AppFrame.tsx";
import { walletError } from "../app/WalletStrip.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque } from "../ui/Cheque.tsx";
import { AmountField, DayPicker, TextField } from "../ui/Fields.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n, type Key } from "../i18n/index.tsx";
import { payerReady, setUpDemo } from "../lib/demo-setup.ts";
import { net, pd } from "../lib/net.ts";
import { DAYS, MEMO_MAX, MIN_UNITS as USDC, cleanMemo, readRequest } from "../lib/request.ts";
import { loadSession, saveSession } from "../lib/session.ts";
import { useWallet, walletMoved } from "../lib/wallet.ts";
import { CopyLink } from "./CopyLink.tsx";
import "./write.css";

/** /write?from=northwind: the form filled in as Northwind paying the visitor. */
const fromNorthwind = () => new URLSearchParams(location.search).get("from") === "northwind";
/** What Northwind pays then, and how long that leaves to try Cash now. */
const GIFT = { units: 250n * USDC, days: 90 };

type Phase = { at: "form" } | { at: "pending" } | { at: "done"; id: string; hash: string } | { at: "failed"; name?: string; message: string };

export function WritePage() {
  const { t, parseMoney, duration } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  useEffect(() => {
    document.title = `${t("write.title")} · Postdated`;
  }, [t]);

  // /write#to=…: opened from a payment request, with the form filled in as it asks.
  const [asked, setAsked] = useState(() => readRequest(location.hash));
  const request = asked === "broken" ? undefined : asked;
  useEffect(() => {
    // Another request pasted over this one changes only the hash, which doesn't load the page again.
    const onHash = () => location.reload();
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const [session, setSession] = useState(loadSession);
  const demo = useMemo(() => (session.secrets && payerReady(session) ? new DemoAccounts(pd, session.secrets) : undefined), [session]);
  const ada = demo?.address("receiver");
  const { wallet, rev } = useWallet();

  // Who pays: the wallet when one is connected, else this tab's Northwind. With both, the visitor picks.
  const [fromPick, setFrom] = useState<"wallet" | "demo" | undefined>(() => (fromNorthwind() ? "demo" : undefined));
  const from = !wallet ? "demo" : !demo ? "wallet" : (fromPick ?? "wallet");
  const byWallet = from === "wallet";
  const signer: Signer | undefined = byWallet ? wallet?.signer : demo?.keys.payer;
  const payer = signer?.publicKey();
  const payees = [...(demo ? (["ada"] as const) : []), ...(wallet && !byWallet ? (["wallet"] as const) : []), "other" as const];
  const [toPick, setTo] = useState<"ada" | "wallet" | "other" | undefined>(() => (request ? "other" : fromNorthwind() ? "wallet" : undefined));
  const to = toPick && payees.some((k) => k === toPick) ? toPick : payees[0];
  const [other, setOther] = useState(request?.to ?? "");
  const [amountText, setAmountText] = useState(() => (request ? fig(request.units) : fromNorthwind() ? fig(GIFT.units) : ""));
  const [days, setDays] = useState<number>(() => request?.days ?? (fromNorthwind() ? GIFT.days : 30));
  const [memo, setMemo] = useState(request?.memo ?? "");
  const [phase, setPhase] = useState<Phase>({ at: "form" });

  // The payer's balance, and whether another payee can be paid USDC at all.
  const [balance, setBalance] = useState<bigint | undefined>();
  useEffect(() => {
    setBalance(undefined);
    if (!payer) return;
    let live = true;
    pd.usdcBalance(payer)
      .then((b) => live && setBalance(b))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [payer, phase.at, rev]);
  const otherId = other.trim();
  const otherValid = isAccountId(otherId);
  const [trust, setTrust] = useState<{ id: string; ok: boolean } | undefined>();
  const toCheck = to === "wallet" ? wallet?.address : to === "other" && otherValid ? otherId : undefined;
  useEffect(() => {
    if (!toCheck) return;
    let live = true;
    pd.canReceiveUsdc(toCheck)
      .then((ok) => live && setTrust({ id: toCheck, ok }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [toCheck, rev]);

  const payee = to === "ada" ? ada : to === "wallet" ? wallet?.address : otherValid ? otherId : undefined;
  const units = parseMoney(amountText);
  const amountProblem =
    amountText === "" ? undefined : units === undefined || units < USDC ? t("write.problem.min") : balance !== undefined && units > balance ? t(byWallet ? "wallet.tooMuch" : "write.problem.balance", { amount: fig(balance) }) : undefined;
  const otherProblem =
    to !== "other" || otherId === "" ? undefined : !otherValid ? t("write.problem.address") : otherId === payer ? t(byWallet ? "wallet.self" : "write.problem.self") : trust?.id === otherId && !trust.ok ? t("write.problem.trust") : undefined;
  const walletProblem = to === "wallet" && trust?.id === wallet?.address && !trust?.ok ? t("write.problem.wallet") : undefined;
  const memoChars = [...memo].length;
  const ready = !!signer && !!payee && !otherProblem && !walletProblem && !!units && !amountProblem && memoChars <= MEMO_MAX && phase.at !== "pending";

  // No Northwind in this tab yet: make the demo accounts here, then fill the form in as Northwind paying the visitor.
  const [setup, setSetup] = useState<{ step?: SetupStep; failed?: boolean }>({});
  const setUp = async () => {
    setSetup({ step: "fund" });
    try {
      const s = await setUpDemo((step) => setSetup({ step }));
      setSession(s);
      setFrom("demo");
      if (!request) {
        setTo("wallet");
        setAmountText((a) => a || fig(GIFT.units));
        setDays(GIFT.days);
      }
      setSetup({});
    } catch {
      setSetup({ failed: true });
    }
  };
  const setUpButton = (
    <Button size={wallet ? "md" : "lg"} busy={!!setup.step} busyLabel={t("steps.accounts.busy")} onClick={() => void setUp()}>
      {t("write.setUp")}
    </Button>
  );
  const setUpFailed = setup.failed && <Notice kind="failed" title={t("notice.failed")}>{t("write.setUpFailed")}</Notice>;

  const submit = async () => {
    if (!signer || !payee || !units) return;
    setPhase({ at: "pending" });
    try {
      const due = await pd.dueIn(days);
      const r = await pd.write(signer, { to: payee, amount: units, due, memo: memo.trim() });
      const id = r.value.toString();
      if (byWallet) walletMoved();
      else {
        const s = loadSession();
        saveSession({ ...s, receipts: [...(s.receipts ?? []), { kind: "write", hash: r.hash, at: Date.now(), id, amount: units.toString() }] });
      }
      setPhase({ at: "done", id, hash: r.hash });
    } catch (e) {
      setPhase({ at: "failed", name: e instanceof PostdatedError ? e.errorName : undefined, message: e instanceof Error ? e.message : String(e) });
    }
  };
  const again = () => {
    setPhase({ at: "form" });
    setAmountText("");
    setMemo("");
    if (asked) {
      setAsked(undefined);
      setOther("");
      setTo(undefined);
      history.replaceState(null, "", "/write");
    }
  };

  // ---- the drawer: the cheque as it is now ---------------------------------------------------------
  const payeeName = to === "ada" ? t("names.receiver") : to === "wallet" && wallet ? shortId(wallet.address) : otherValid ? shortId(otherId) : t("write.someone");
  const link = phase.at === "done" ? `${location.origin}/cheques/${phase.id}` : undefined;
  const drawer = (
    <div className="pd-write__drawer">
      <h2 className="pd-write__dtitle">{phase.at === "done" ? t("cheques.drawer.title", { id: phase.id }) : t("write.drawerTitle")}</h2>
      <Cheque
        state={phase.at === "done" ? "locked" : phase.at === "pending" ? "pending" : "draft"}
        number={phase.at === "done" ? phase.id : undefined}
        writeTx={phase.at === "done" ? phase.hash : undefined}
        payee={payeeName}
        payer={byWallet && payer ? shortId(payer) : t("names.payer")}
        payerId={payer}
        amount={units && !amountProblem ? units : 0n}
        memo={memo.trim() || undefined}
        dueDay={days}
        contractId={net.contracts.cheque}
        linkNumber={phase.at === "done"}
      />
      {phase.at === "done" && link ? (
        <div className="pd-write__link">
          <p>{t("write.written", { id: phase.id })}</p>
          <CopyLink href={link} />
          <p className="pd-write__tx">
            {t("cheques.drawer.facts.write")} <Id value={phase.hash} kind="tx" copy={false} />
          </p>
        </div>
      ) : (
        <p className="pd-write__hint">{phase.at === "pending" ? t("write.pending") : t("write.draftHint")}</p>
      )}
    </div>
  );

  return (
    <AppFrame page="write" drawer={drawer} drawerLabel={t("write.drawerTitle")} inline>
      <header className="pd-write__head">
        <h1 className="pd-write__title">{t("write.title")}</h1>
        <p className="pd-write__lede">{t("write.lede")}</p>
        {!asked && (
          <p className="pd-write__switch">
            <a href="/request">{t("request.toRequest")}</a>
          </p>
        )}
      </header>

      {asked === "broken" && (
        <Notice kind="failed" title={t("request.brokenTitle")}>
          {t("request.broken")}
        </Notice>
      )}
      {request && phase.at !== "done" && (
        <Notice kind="info" title={t("request.askedTitle", { amount: fig(request.units) })}>
          {t("request.asked")}
          <span className="pd-write__asker">{request.to}</span>
        </Notice>
      )}

      {!signer ? (
        <div className="pd-write__anon">
          <p>{t(request ? "request.anon" : "write.anon")}</p>
          {setUpFailed}
          <div className="pd-write__actions">
            {setUpButton}
            <Button kind="outline" href="/try" arrow>
              {t("app.run")}
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="pd-write__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void submit();
          }}
        >
          {!demo && !request && phase.at === "form" && (
            <>
              <Notice kind="info" title={t("write.receiveTitle")} action={setUpButton}>
                {t("write.receive")}
              </Notice>
              {setUpFailed}
            </>
          )}
          {demo && wallet && (
            <fieldset className="pd-write__payee" disabled={phase.at === "pending"}>
              <legend className="pd-input__label">{t("wallet.from")}</legend>
              <div className="pd-days" role="radiogroup" aria-label={t("wallet.from")}>
                {(["wallet", "demo"] as const).map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={from === k} className={`pd-days__seg${from === k ? " is-on" : ""}`} onClick={() => setFrom(k)}>
                    {k === "wallet" ? t("wallet.mine") : t("names.payer")}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          <fieldset className="pd-write__payee" disabled={phase.at === "pending"}>
            <legend className="pd-input__label">{t("write.payee")}</legend>
            {payees.length > 1 && (
              <div className="pd-days" role="radiogroup" aria-label={t("write.payee")}>
                {payees.map((k) => (
                  <button key={k} type="button" role="radio" aria-checked={to === k} className={`pd-days__seg${to === k ? " is-on" : ""}`} onClick={() => setTo(k)}>
                    {k === "ada" ? t("write.toAda") : k === "wallet" ? t("wallet.mine") : t("write.toOther")}
                  </button>
                ))}
              </div>
            )}
            {to === "other" ? (
              <TextField label={t("write.address")} value={other} onChange={setOther} placeholder="G…" mono problem={otherProblem} help={t("write.addressHelp")} />
            ) : (
              <span className={`pd-input__help${walletProblem ? " is-problem" : ""}`}>{walletProblem ?? t(to === "wallet" ? "wallet.payeeHelp" : "write.adaHelp")}</span>
            )}
          </fieldset>
          <AmountField
            label={t("write.amount")}
            value={amountText}
            onChange={setAmountText}
            placeholder={t("write.amountHint")}
            problem={amountProblem}
            help={balance !== undefined ? t(byWallet ? "wallet.balance" : "write.balance", { amount: fig(balance) }) : undefined}
            disabled={phase.at === "pending"}
          />
          <DayPicker label={t("write.days")} days={DAYS} value={days} onChange={setDays} help={t("landing.quote.help", { n: days, time: duration(days * net.daySeconds) })} disabled={phase.at === "pending"} />
          <TextField
            label={t("write.memo")}
            value={memo}
            onChange={(v) => setMemo(cleanMemo(v))}
            placeholder={t("write.memoPlaceholder")}
            max={MEMO_MAX}
            disabled={phase.at === "pending"}
          />
          {phase.at === "failed" && (
            <Notice kind="failed" title={t("notice.failed")}>
              {walletError(t, phase.name) ??
                (phase.name && ["InvalidAmount", "DueTooSoon", "DueTooFar", "InvalidRecipient"].includes(phase.name) ? t(`write.error.${phase.name}` as Key) : t("write.error.other"))}
            </Notice>
          )}
          <div className="pd-write__actions">
            {phase.at === "done" ? (
              <>
                <Button href={`/cheques/${phase.id}`} arrow>
                  {t("write.open")}
                </Button>
                <Button kind="outline" onClick={again}>
                  {t("write.another")}
                </Button>
              </>
            ) : (
              <Button busy={phase.at === "pending"} busyLabel={t("write.busy")} disabled={!ready} reason={!ready && phase.at === "form" && !payee ? t("write.needPayee") : !ready && phase.at === "form" && !units ? t("write.needAmount") : undefined} onClick={() => void submit()}>
                {t("write.cta")}
              </Button>
            )}
          </div>
        </form>
      )}
    </AppFrame>
  );
}
