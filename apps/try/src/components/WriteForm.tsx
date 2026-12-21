import { formatUsdc } from "@postdated/sdk";
import type { StepState } from "../App.tsx";
import { demoDays, realDuration, short } from "../lib/format.ts";
import type { WrittenCheque } from "../lib/session.ts";
import { TxLink } from "./TxLink.tsx";

export interface Draft {
  amount: string;
  days: number;
  memo: string;
}

const TERMS = [7, 30, 90];
const MEMO_MAX = 48;

export function WriteForm(p: {
  draft: Draft;
  onDraft: (d: Draft) => void;
  units?: bigint;
  payerBalance?: bigint;
  receiver?: string;
  daySeconds: number;
  state: StepState;
  cheque?: WrittenCheque;
  dueLeft?: number;
  onWrite: () => void;
  disabled: boolean;
}) {
  if (p.cheque) {
    return (
      <div className="written">
        <p>
          Cheque No. {p.cheque.id} is on chain. <strong className="mono">{formatUsdc(BigInt(p.cheque.amount))} USDC</strong> left the payer and is locked in
          the cheque contract until it's due
          {p.dueLeft !== undefined && p.dueLeft > 0 ? (
            <>
              , in <strong>{demoDays(p.dueLeft, p.daySeconds)}</strong> on the demo clock ({realDuration(p.dueLeft)})
            </>
          ) : null}
          .
        </p>
        <TxLink hash={p.cheque.hash} label={`Write transaction ${p.cheque.hash.slice(0, 6)}`} />
      </div>
    );
  }

  const tooMuch = p.units !== undefined && p.payerBalance !== undefined && p.units > p.payerBalance;
  const invalid = p.units === undefined || p.units <= 0n || tooMuch;
  const amountError = p.units === undefined ? "Enter an amount like 2,000 or 125.50." : p.units <= 0n ? "A cheque must be for more than zero." : tooMuch ? `The payer has ${formatUsdc(p.payerBalance!)} USDC.` : undefined;
  const busy = p.state.state === "running";

  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid && !busy && !p.disabled) p.onWrite();
      }}
    >
      <fieldset disabled={p.disabled || busy}>
        <div className="field">
          <span className="field__label" id="payto">Pay to</span>
          <span className="field__static mono" aria-labelledby="payto">
            Receiver {p.receiver ? `· ${short(p.receiver, 4)}` : ""}
          </span>
        </div>

        <label className="field">
          <span className="field__label">Amount</span>
          <span className="field__money">
            <input
              className="mono"
              inputMode="decimal"
              autoComplete="off"
              value={p.draft.amount}
              aria-invalid={!!amountError && !p.disabled}
              aria-describedby="amount-help"
              onChange={(e) => p.onDraft({ ...p.draft, amount: e.target.value })}
            />
            <span className="field__unit">USDC</span>
          </span>
          <span id="amount-help" className={`field__help${amountError && !p.disabled ? " field__help--error" : ""}`}>
            {amountError && !p.disabled ? amountError : p.payerBalance !== undefined ? `The payer holds ${formatUsdc(p.payerBalance)} USDC.` : "The payer gets 2,500 test USDC from the tap."}
          </span>
        </label>

        <div className="field" role="radiogroup" aria-labelledby="due-label">
          <span className="field__label" id="due-label">Due in</span>
          <div className="segmented">
            {TERMS.map((d) => (
              <label key={d} className={`segmented__opt${p.draft.days === d ? " is-on" : ""}`}>
                <input type="radio" name="days" value={d} checked={p.draft.days === d} onChange={() => p.onDraft({ ...p.draft, days: d })} />
                <span className="segmented__main">{d} days</span>
                <span className="segmented__sub">{realDuration(d * p.daySeconds)} real</span>
              </label>
            ))}
          </div>
          <span className="field__help">Demo clock: 1 day = {p.daySeconds} s, so you can watch it fall due.</span>
        </div>

        <label className="field">
          <span className="field__label">Memo</span>
          <input value={p.draft.memo} maxLength={MEMO_MAX} onChange={(e) => p.onDraft({ ...p.draft, memo: e.target.value })} />
        </label>
      </fieldset>

      {p.state.state === "failed" && (
        <p className="note note--error" role="alert">
          {p.state.error}
        </p>
      )}

      <div className="actions">
        <button type="submit" className="btn btn--primary" disabled={p.disabled || invalid || busy}>
          {busy ? "Writing on chain…" : p.units && p.units > 0n ? `Write it · lock ${formatUsdc(p.units)} USDC` : "Write it"}
        </button>
        <span className="actions__hint">{p.disabled ? "Open the accounts first." : "Signed with the payer's key in this tab."}</span>
      </div>
    </form>
  );
}
