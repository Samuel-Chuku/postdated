import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import "./rail.css";

/**
 * What a Locked or Held-by-pool cheque is worth today: a track from day 0 to the due day, filled to today,
 * with the Cash now value above the marker. The value comes from the SDK's quote, never computed here.
 */
export function MaturityRail({ day, term, value, label, todayLabel, worthLabel, startLabel, dueLabel, paidLine }: {
  day: number;
  term: number;
  /** The Cash now value today. Left out when a quote on the same screen already shows it. */
  value?: bigint;
  /** Accessible name of the whole rail. */
  label: string;
  /** "Today, day 12". */
  todayLabel: string;
  /** "worth {amount} if cashed now": {amount} becomes the figure. */
  worthLabel: string;
  /** "day 0" and "day 30 · face value". */
  startLabel: string;
  dueLabel: string;
  /** Once paid, the rail collapses to this one line. */
  paidLine?: ReactNode;
}) {
  if (paidLine) return <p className="pd-rail-paid">{paidLine}</p>;
  const t = Math.max(0, Math.min(1, term > 0 ? day / term : 0));
  const pct = `${t * 100}%`;
  // Centred on the marker in the middle of the rail, sliding to left- or right-aligned near the ends.
  const anchor = t < 0.2 ? (t / 0.2) * 50 : t > 0.8 ? 50 + ((t - 0.8) / 0.2) * 50 : 50;
  const [before, after] = worthLabel.split("{amount}");
  const text = (
    <>
      {todayLabel}
      {value !== undefined && (
        <>
          {" · "}
          {before}
          <Figure units={value} size="small" unit={false} className="pd-rail__value" />
          {after}
        </>
      )}
    </>
  );
  return (
    <div className="pd-rail-wrap" role="img" aria-label={`${label}: ${todayLabel}`}>
      <p className="pd-rail__line">{text}</p>
      <div className="pd-rail">
        <p className="pd-rail__label" style={{ left: pct, transform: `translateX(-${anchor}%)` }}>
          {text}
        </p>
        <span className="pd-rail__track" aria-hidden="true">
          <span className="pd-rail__fill" style={{ width: pct }} />
        </span>
        <span className="pd-rail__marker" style={{ left: pct }} aria-hidden="true" />
        <span className="pd-rail__end pd-rail__end--start">{startLabel}</span>
        <span className="pd-rail__end pd-rail__end--due">{dueLabel}</span>
      </div>
    </div>
  );
}
