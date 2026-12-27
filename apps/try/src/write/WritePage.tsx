// /write (S1): write a cheque to anyone. The form is the main column; the drawer shows the cheque as a live
// Draft, then Pending, then Locked, and finally its permanent link. Signed with this tab's payer key.
import { useEffect, useMemo, useState } from "react";
import { DemoAccounts, PostdatedError, isAccountId } from "@postdated/sdk";
import { AppFrame } from "../app/AppFrame.tsx";
import { Button } from "../ui/Button.tsx";
import { Cheque } from "../ui/Cheque.tsx";
import { AmountField, DayPicker, TextField } from "../ui/Fields.tsx";
import { Id, shortId } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n, type Key } from "../i18n/index.tsx";
import { net, pd } from "../lib/net.ts";
import { loadSession, saveSession } from "../lib/session.ts";
import "./write.css";

const USDC = 10_000_000n;
const DAYS = [7, 14, 30, 60, 90];
const MEMO_MAX = 64;

type Phase = { at: "form" } | { at: "pending" } | { at: "done"; id: string; hash: string } | { at: "failed"; name?: string; message: string };

export function WritePage() {
  const { t, parseMoney, duration } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  useEffect(() => {
    document.title = `${t("write.title")} · Postdated`;
  }, [t]);

  const session = useMemo(() => loadSession(), []);
  const demo = useMemo(() => (session.secrets ? new DemoAccounts(pd, session.secrets) : undefined), [session.secrets]);
  const ada = demo?.address("receiver");
  const payer = demo?.address("payer");

  const [to, setTo] = useState<"ada" | "other">("ada");
  const [other, setOther] = useState("");
  const [amountText, setAmountText] = useState("");
  const [days, setDays] = useState<number>(30);
  const [memo, setMemo] = useState("");
  const [phase, setPhase] = useState<Phase>({ at: "form" });

  // The payer's balance, and whether another payee can be paid USDC at all.
  const [balance, setBalance] = useState<bigint | undefined>();
  useEffect(() => {
    if (!payer) return;
    pd.usdcBalance(payer).then(setBalance).catch(() => undefined);
  }, [payer, phase.at]);
  const otherId = other.trim();
  const otherValid = isAccountId(otherId);
  const [trust, setTrust] = useState<{ id: string; ok: boolean } | undefined>();
  useEffect(() => {
    if (to !== "other" || !otherValid) return;
    let live = true;
    pd.canReceiveUsdc(otherId)
      .then((ok) => live && setTrust({ id: otherId, ok }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [to, otherId, otherValid]);

  const payee = to === "ada" ? ada : otherValid ? otherId : undefined;
  const units = parseMoney(amountText);
  const amountProblem =
    amountText === "" ? undefined : units === undefined || units < USDC ? t("write.problem.min") : balance !== undefined && units > balance ? t("write.problem.balance", { amount: fig(balance) }) : undefined;
  const otherProblem =
    to !== "other" || otherId === "" ? undefined : !otherValid ? t("write.problem.address") : otherId === payer ? t("write.problem.self") : trust?.id === otherId && !trust.ok ? t("write.problem.trust") : undefined;
  const memoChars = [...memo].length;
  const ready = !!demo && !!payee && !otherProblem && !!units && !amountProblem && memoChars <= MEMO_MAX && phase.at !== "pending";

  const submit = async () => {
    if (!demo || !payee || !units) return;
    setPhase({ at: "pending" });
    try {
      const due = await pd.dueIn(days);
      const r = await pd.write(demo.keys.payer, { to: payee, amount: units, due, memo: memo.trim() });
      const id = r.value.toString();
      const s = loadSession();
      saveSession({ ...s, receipts: [...(s.receipts ?? []), { kind: "write", hash: r.hash, at: Date.now(), id, amount: units.toString() }] });
      setPhase({ at: "done", id, hash: r.hash });
    } catch (e) {
      setPhase({ at: "failed", name: e instanceof PostdatedError ? e.errorName : undefined, message: e instanceof Error ? e.message : String(e) });
    }
  };
  const again = () => {
    setPhase({ at: "form" });
    setAmountText("");
    setMemo("");
  };

  // ---- the drawer: the cheque as it is now ---------------------------------------------------------
  const payeeName = to === "ada" ? t("names.receiver") : otherValid ? shortId(otherId) : t("write.someone");
  const link = phase.at === "done" ? `${location.origin}/cheques/${phase.id}` : undefined;
  const [copied, setCopied] = useState(false);
  const drawer = (
    <div className="pd-write__drawer">
      <h2 className="pd-write__dtitle">{phase.at === "done" ? t("cheques.drawer.title", { id: phase.id }) : t("write.drawerTitle")}</h2>
      <Cheque
        state={phase.at === "done" ? "locked" : phase.at === "pending" ? "pending" : "draft"}
        number={phase.at === "done" ? phase.id : undefined}
        writeTx={phase.at === "done" ? phase.hash : undefined}
        payee={payeeName}
        payer={t("names.payer")}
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
          <span className="pd-write__url">
            <a href={`/cheques/${phase.id}`}>{link}</a>
            <button
              type="button"
              className="pd-write__copy"
              onClick={() =>
                navigator.clipboard
                  .writeText(link)
                  .then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1600);
                  })
                  .catch(() => undefined)
              }
            >
              {copied ? ui.id.copied : ui.id.copy}
            </button>
          </span>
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
      </header>

      {!demo ? (
        <div className="pd-write__anon">
          <p>{t("write.anon")}</p>
          <Button href="/try" arrow>
            {t("app.run")}
          </Button>
        </div>
      ) : (
        <form
          className="pd-write__form"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void submit();
          }}
        >
          <fieldset className="pd-write__payee" disabled={phase.at === "pending"}>
            <legend className="pd-input__label">{t("write.payee")}</legend>
            <div className="pd-days" role="radiogroup" aria-label={t("write.payee")}>
              {(["ada", "other"] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={to === k} className={`pd-days__seg${to === k ? " is-on" : ""}`} onClick={() => setTo(k)}>
                  {k === "ada" ? t("write.toAda") : t("write.toOther")}
                </button>
              ))}
            </div>
            {to === "other" ? (
              <TextField label={t("write.address")} value={other} onChange={setOther} placeholder="G…" mono problem={otherProblem} help={t("write.addressHelp")} />
            ) : (
              <span className="pd-input__help">{t("write.adaHelp")}</span>
            )}
          </fieldset>
          <AmountField
            label={t("write.amount")}
            value={amountText}
            onChange={setAmountText}
            placeholder={fig(250n * USDC)}
            problem={amountProblem}
            help={balance !== undefined ? t("write.balance", { amount: fig(balance) }) : undefined}
            disabled={phase.at === "pending"}
          />
          <DayPicker label={t("write.days")} days={DAYS} value={days} onChange={setDays} help={t("landing.quote.help", { n: days, time: duration(days * net.daySeconds) })} disabled={phase.at === "pending"} />
          <TextField
            label={t("write.memo")}
            value={memo}
            onChange={(v) => setMemo([...v].slice(0, MEMO_MAX).join(""))}
            placeholder={t("write.memoPlaceholder")}
            max={MEMO_MAX}
            disabled={phase.at === "pending"}
          />
          {phase.at === "failed" && (
            <Notice kind="failed" title={t("notice.failed")}>
              {phase.name && ["InvalidAmount", "DueTooSoon", "DueTooFar", "InvalidRecipient"].includes(phase.name) ? t(`write.error.${phase.name}` as Key) : t("write.error.other")}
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
