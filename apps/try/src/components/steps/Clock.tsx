import type { SettleResult } from "@postdated/sdk";
import type { StepState } from "../../App.tsx";
import { useI18n } from "../../i18n/index.tsx";
import { TxLink } from "../TxLink.tsx";
import { Arrow } from "./Accounts.tsx";

/** Step 5: wait for the demo clock to reach the due date, then settle. Anyone may settle. */
export function ClockStep(p: {
  chequeId: string;
  face: bigint;
  /** Seconds left until the due date, on the chain's clock. */
  secondsLeft?: number;
  /** The cheque's term in protocol days, for the progress bar. */
  termDays: number;
  daySeconds: number;
  state: StepState;
  result?: SettleResult;
  onSettle: () => void;
}) {
  const { t, money: exact, days, duration } = useI18n();
  const money = (units: bigint) => exact(units, 2, 2);
  const left = Math.max(0, p.secondsLeft ?? 0);
  const due = p.secondsLeft !== undefined && p.secondsLeft <= 0;
  const running = p.state.state === "running";

  if (p.result) {
    const r = p.result;
    return (
      <>
        <div className="paid paid--settled" role="status">
          <span className="paid__label">{t("clock.paid")}</span>
          <span className="paid__amount">
            <span className="mono">{money(BigInt(r.amount))}</span> <span className="paid__ccy">USDC</span>
          </span>
        </div>
        <ul className="facts">
          <li>{t(r.holder === "pool" ? "clock.toPool" : "clock.toReceiver", { id: p.chequeId, face: money(BigInt(r.amount)) })}</li>
          {r.gain && <li>{t("clock.gain", { gain: money(BigInt(r.gain)) })}</li>}
          <li>{t("clock.final", { id: p.chequeId })}</li>
        </ul>
        <ol className="checklist">
          <li className="check check--done">
            <span className="check__mark" aria-hidden="true" />
            <span className="check__text">{r.hash ? t("clock.settle", { id: p.chequeId }) : t("clock.already")}</span>
            {r.hash && <TxLink hash={r.hash} />}
          </li>
        </ol>
      </>
    );
  }

  const term = p.termDays * p.daySeconds;
  const elapsed = term > 0 ? Math.min(1, Math.max(0, 1 - left / term)) : 1;
  return (
    <>
      <p className="panel__lede">{t("clock.lede")}</p>

      <div className={`countdown${due ? " is-due" : ""}`} aria-live="polite">
        <span className="countdown__label">{due ? t("clock.due") : t("clock.left")}</span>
        {!due && (
          <span className="countdown__days mono">{p.secondsLeft === undefined ? "—" : days(left, p.daySeconds)}</span>
        )}
        <span className="countdown__meter" aria-hidden="true">
          <span className="countdown__fill" style={{ transform: `scaleX(${elapsed})` }} />
        </span>
        <span className="countdown__real">
          {!due && <>{t("clock.real", { real: duration(left) })} · </>}
          {t("cheque.clock", { s: p.daySeconds })}
        </span>
      </div>

      {p.state.state === "failed" && (
        <p className="note note--error" role="alert">
          {p.state.error}
        </p>
      )}

      <div className="panel__actions">
        <button type="button" className="btn btn--primary btn--lg" onClick={p.onSettle} disabled={!due || running}>
          {running && <span className="spinner" aria-hidden="true" />}
          {running
            ? t("clock.running")
            : !due
              ? t("clock.wait")
              : p.state.state === "failed"
                ? t("clock.retry")
                : t("clock.cta", { id: p.chequeId, amount: money(p.face) })}
          {!running && due && <Arrow />}
        </button>
        <span className="panel__hint">{t("clock.hint")}</span>
      </div>
    </>
  );
}
