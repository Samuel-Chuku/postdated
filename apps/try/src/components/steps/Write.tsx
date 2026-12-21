import { useState } from "react";
import type { StepState } from "../../App.tsx";
import { useI18n } from "../../i18n/index.tsx";
import { Arrow } from "./Accounts.tsx";

export interface Draft {
  amount: string;
  days: number;
  memo: string;
}

const TERMS = [7, 30, 90];
const QUICK = [500, 1000, 2000];
const MEMO_MAX = 48;

export function WriteStep(p: {
  draft: Draft;
  onDraft: (d: Draft) => void;
  units?: bigint;
  payerBalance?: bigint;
  daySeconds: number;
  state: StepState;
  onWrite: () => void;
}) {
  const { t, money, duration, num } = useI18n();
  const [touched, setTouched] = useState(false);
  const tooMuch = p.units !== undefined && p.payerBalance !== undefined && p.units > p.payerBalance;
  const invalid = p.units === undefined || p.units <= 0n || tooMuch;
  const amountError =
    p.units === undefined
      ? t("write.errFormat")
      : p.units <= 0n
        ? t("write.errZero")
        : tooMuch
          ? t("write.errTooMuch", { amount: money(p.payerBalance!) })
          : undefined;
  const showError = amountError && (touched || p.draft.amount !== "");
  const busy = p.state.state === "running";

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        setTouched(true);
        if (!invalid && !busy) p.onWrite();
      }}
    >
      <p className="panel__lede">{t("write.lede")}</p>
      <fieldset disabled={busy}>
        <div className="field">
          <div className="field__row">
            <label className="field__label" htmlFor="amount">
              {t("write.amount")}
            </label>
            <div className="quick">
              {QUICK.map((q) => (
                <button
                  key={q}
                  type="button"
                  className={`quick__btn mono${p.units === BigInt(q) * 10_000_000n ? " is-on" : ""}`}
                  onClick={() => p.onDraft({ ...p.draft, amount: String(q) })}
                >
                  {num(q)}
                </button>
              ))}
            </div>
          </div>
          <div className={`money${showError ? " money--error" : ""}`}>
            <input
              id="amount"
              className="mono money__input"
              inputMode="decimal"
              autoComplete="off"
              value={p.draft.amount}
              aria-invalid={!!showError}
              aria-describedby="amount-help"
              onBlur={() => setTouched(true)}
              onChange={(e) => p.onDraft({ ...p.draft, amount: e.target.value })}
            />
            <span className="money__unit">USDC</span>
          </div>
          <span id="amount-help" className={`field__help${showError ? " field__help--error" : ""}`}>
            {showError ? amountError : p.payerBalance !== undefined ? t("write.holds", { amount: money(p.payerBalance) }) : "\u00a0"}
          </span>
        </div>

        <div className="field" role="radiogroup" aria-labelledby="due-label">
          <span className="field__label" id="due-label">
            {t("write.due")}
          </span>
          <div className="segmented">
            {TERMS.map((d) => (
              <label key={d} className={`segmented__opt${p.draft.days === d ? " is-on" : ""}`}>
                <input type="radio" name="days" value={d} checked={p.draft.days === d} onChange={() => p.onDraft({ ...p.draft, days: d })} />
                <span className="segmented__main">{t("units.term", { n: d })}</span>
                <span className="segmented__sub">{t("write.real", { t: duration(d * p.daySeconds) })}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="memo">
            {t("write.memo")}
          </label>
          <input id="memo" className="text" value={p.draft.memo} maxLength={MEMO_MAX} onChange={(e) => p.onDraft({ ...p.draft, memo: e.target.value })} />
        </div>
      </fieldset>

      {p.state.state === "failed" && (
        <p className="note note--error" role="alert">
          {p.state.error}
        </p>
      )}

      <div className="panel__actions">
        <button type="submit" className="btn btn--ink btn--lg" disabled={invalid || busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? t("write.running") : p.units && p.units > 0n ? t("write.cta", { amount: money(p.units, 0) }) : t("write.ctaPlain")}
          {!busy && <Arrow />}
        </button>
        <span className="panel__hint">{t("write.hint")}</span>
      </div>
    </form>
  );
}
