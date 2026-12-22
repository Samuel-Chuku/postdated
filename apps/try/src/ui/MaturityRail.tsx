import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import "./rail.css";

/**
 * What the cheque is worth today, from written (left) to due (right). The value line is the Cash now
 * price rising to face value; the marker moves once per demo day. The value comes from the SDK's quote.
 */
export function MaturityRail({ day, term, value, label, todayLabel, valueLabel, dayLabel, paidLine }: {
  day: number;
  term: number;
  /** The Cash now value today. Left out when a Quote on the same screen already shows it. */
  value?: bigint;
  label: string;
  todayLabel: string;
  valueLabel: string;
  dayLabel: (n: number) => string;
  /** Once paid, the rail collapses to this one line. */
  paidLine?: ReactNode;
}) {
  if (paidLine) return <p className="pd-rail-paid">{paidLine}</p>;
  const t = Math.max(0, Math.min(1, term > 0 ? day / term : 0));
  const pct = `${t * 100}%`;
  const ticks = Array.from({ length: Math.floor(term / 5) + 1 }, (_, i) => (i * 5) / term).filter((x) => x <= 1);
  const text = (
    <>
      {todayLabel}
      {value !== undefined && (
        <>
          {" · "}
          {valueLabel} <Figure units={value} size="small" unit={false} className="pd-rail__value" />
        </>
      )}
    </>
  );
  return (
    <div className="pd-rail-wrap" role="img" aria-label={`${label}: ${todayLabel}`}>
      <p className="pd-rail__line">{text}</p>
      <div className="pd-rail">
        <svg className="pd-rail__value-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="60" x2="100" y2="0" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="pd-rail__track" aria-hidden="true" />
        {ticks.map((x, i) => (
          <span key={i} className="pd-rail__tick" style={{ left: `${x * 100}%` }} aria-hidden="true" />
        ))}
        <span className="pd-rail__end pd-rail__end--start">{dayLabel(0)}</span>
        <span className="pd-rail__end pd-rail__end--due">{dayLabel(term)}</span>
        <span className="pd-rail__marker" style={{ left: pct }} aria-hidden="true" />
        <p className={`pd-rail__label ${t > 0.5 ? "is-left" : ""}`} style={{ left: pct }}>
          {text}
        </p>
      </div>
    </div>
  );
}
