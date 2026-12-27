import type { ReactNode } from "react";
import "./fields.css";

/** An amount field: right-aligned figures with "USDC" inside the right edge. Validation is one plain sentence. */
export function AmountField({ label, value, onChange, placeholder, help, problem, disabled }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  help?: ReactNode;
  problem?: string;
  disabled?: boolean;
}) {
  return (
    <label className="pd-input">
      <span className="pd-input__label">{label}</span>
      <span className="pd-input__box">
        <input className="is-amount" inputMode="decimal" autoComplete="off" value={value} placeholder={placeholder} disabled={disabled} aria-invalid={!!problem} onChange={(e) => onChange(e.target.value)} />
        <span className="pd-input__unit">USDC</span>
      </span>
      {problem ? <span className="pd-input__help is-problem">{problem}</span> : help ? <span className="pd-input__help">{help}</span> : null}
    </label>
  );
}

/** A text field, with an optional counter ("12 / 64") beside the label. */
export function TextField({ label, value, onChange, placeholder, help, problem, max, mono, disabled }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  help?: ReactNode;
  problem?: string;
  max?: number;
  mono?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className="pd-input">
      <span className="pd-input__label">
        {label}
        {max !== undefined && <span className="pd-input__count">{`${[...value].length} / ${max}`}</span>}
      </span>
      <span className="pd-input__box is-wide">
        <input className={mono ? "is-mono" : undefined} autoComplete="off" spellCheck={false} value={value} placeholder={placeholder} disabled={disabled} aria-invalid={!!problem} onChange={(e) => onChange(e.target.value)} />
      </span>
      {problem ? <span className="pd-input__help is-problem">{problem}</span> : help ? <span className="pd-input__help">{help}</span> : null}
    </label>
  );
}

/** The day picker: 40 px segments; the selected one on the field green. */
export function DayPicker({ label, days, value, onChange, help, disabled }: {
  label: string;
  days: number[];
  value?: number;
  onChange: (n: number) => void;
  help?: ReactNode;
  disabled?: boolean;
}) {
  const id = `pd-days-${label.replace(/\W+/g, "-")}`;
  return (
    <div className="pd-input">
      <span className="pd-input__label" id={id}>
        {label}
      </span>
      <div className="pd-days" role="radiogroup" aria-labelledby={id}>
        {days.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} disabled={disabled} className={`pd-days__seg${value === n ? " is-on" : ""}`} onClick={() => onChange(n)}>
            {n}
          </button>
        ))}
      </div>
      {help && <span className="pd-input__help">{help}</span>}
    </div>
  );
}
