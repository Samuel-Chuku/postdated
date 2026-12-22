import { CASH_STEPS, type CashStep as CashStepId, type Quote } from "@postdated/sdk";
import type { StepState } from "../../App.tsx";
import { useI18n, type Key } from "../../i18n/index.tsx";
import { TxLink } from "../TxLink.tsx";
import { Arrow } from "./Accounts.tsx";

export interface CashFailure {
  message: string;
  /** Contract error name, e.g. TooCloseToDue; worded in the visitor's language when known. */
  name?: string;
}

export function CashStep(p: {
  chequeId: string;
  face: bigint;
  /** Seconds left until the due date, on the chain's clock. */
  secondsLeft?: number;
  daySeconds: number;
  quote?: Quote;
  quoteFailed: boolean;
  steps: Record<CashStepId, StepState>;
  failed?: CashFailure;
  /** Set once the pool has bought the cheque: what the receiver was paid (null if this tab didn't see it). */
  paid?: bigint | null;
  onCash: () => void;
}) {
  const { t, money: exact, days } = useI18n();
  // Cents on screen; the exact on-chain amount is in the receipts.
  const money = (units: bigint) => exact(units, 2, 2);
  const running = CASH_STEPS.some((s) => p.steps[s].state === "running");
  const started = CASH_STEPS.some((s) => p.steps[s].state !== "idle");

  const checklist = started && (
    <ol className="checklist" aria-live="polite">
      {CASH_STEPS.map((s) => (
        <li key={s} className={`check check--${p.steps[s].state}`}>
          <span className="check__mark" aria-hidden="true" />
          <span className="check__text">{t(`cash.${s === "cash" ? "sell" : s}` as Key, { id: p.chequeId })}</span>
          {p.steps[s].state === "done" && <TxLink hash={p.steps[s].hash ?? ""} />}
        </li>
      ))}
    </ol>
  );

  if (p.paid !== undefined) {
    return (
      <>
        <div className="paid" role="status">
          <span className="paid__label">{t("cash.paid")}</span>
          <span className="paid__amount">
            <span className="mono" title={p.paid !== null ? exact(p.paid) : undefined}>{p.paid !== null ? money(p.paid) : "—"}</span> <span className="paid__ccy">USDC</span>
          </span>
        </div>
        <ul className="facts">
          <li>{t("cash.owner", { id: p.chequeId, face: money(p.face) })}</li>
          {p.paid !== null && <li>{t("cash.gain", { gain: money(p.face - p.paid) })}</li>}
        </ul>
        {checklist}
      </>
    );
  }

  const q = p.quote;
  return (
    <>
      <p className="panel__lede">{t("cash.lede")}</p>

      <div className={`quote${q ? "" : " is-loading"}`} aria-live="polite">
        <div className="quote__now">
          <span className="quote__label">{t("cash.now")}</span>
          <span className="quote__price mono">{q ? money(q.price) : "—"}</span>
        </div>
        <div className="quote__later">
          <span className="quote__label">{t("cash.later")}</span>
          <span className="quote__face mono">{money(p.face)}</span>
        </div>
        <p className="quote__off">
          {q && p.secondsLeft !== undefined && p.secondsLeft > 0
            ? t("cash.off", { amount: money(q.face - q.price), days: days(p.secondsLeft, p.daySeconds) })
            : t("cash.quoting")}
        </p>
        <p className="quote__live">
          <span className="live-dot" aria-hidden="true" />
          {t("cash.live")}
        </p>
      </div>
      {q && q.fee > 0n && <p className="panel__fine">{t("cash.fee", { fee: money(q.fee) })}</p>}
      {p.quoteFailed && !q && <p className="note note--warn">{t("stats.rpc")}</p>}

      {checklist}

      {p.failed && (
        <p className="note note--error" role="alert">
          {p.failed.name === "TooCloseToDue" ? t("cash.late") : p.failed.message}
        </p>
      )}

      <div className="panel__actions">
        <button type="button" className="btn btn--primary btn--lg" onClick={p.onCash} disabled={running || p.failed?.name === "TooCloseToDue"}>
          {running && <span className="spinner" aria-hidden="true" />}
          {running ? t("cash.running") : p.failed ? t("cash.retry") : q ? t("cash.cta", { amount: money(q.price) }) : t("cash.ctaPlain")}
          {!running && <Arrow />}
        </button>
        <span className="panel__hint">{t("cash.hint")}</span>
      </div>
    </>
  );
}
