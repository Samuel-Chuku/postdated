import type { ReactNode } from "react";
import { Check, Snowflake } from "lucide-react";
import { Figure } from "./Figure.tsx";
import { Id } from "./Id.tsx";
import "./venue.css";

/**
 * Where the pool's spare cash sits, as one strip whose whole look is its state: green and ticked while the Blend pool is
 * active, inverted with a snowflake and engraving lines once it isn't. The words say it too, so colour is never alone.
 */
export function VenuePanel({ label, id, state, title, text, parkedLabel, parked, reading, foot }: {
  /** What this is, above the state: the venue's name. */
  label: string;
  id: string;
  state?: "active" | "ice" | "frozen" | "setup";
  title?: string;
  text?: string;
  parkedLabel: string;
  parked?: bigint;
  reading: string;
  foot?: ReactNode;
}) {
  const active = state === "active";
  return (
    <section className="pd-venue" aria-label={label}>
      <div className={`pd-venue__strip${state ? (active ? " is-active" : " is-ice") : ""}`} aria-live="polite">
        {state && <span className="pd-venue__icon">{active ? <Check size={24} strokeWidth={2.25} aria-hidden="true" /> : <Snowflake size={24} strokeWidth={1.75} aria-hidden="true" />}</span>}
        <div className="pd-venue__state">
          <span className="pd-venue__label">
            {label} <Id value={id} kind="contract" copy={false} />
          </span>
          <span className="pd-venue__title">{state ? title : reading}</span>
          {state && <span className="pd-venue__text">{text}</span>}
        </div>
        <div className="pd-venue__parked">
          <span className="pd-venue__label">{parkedLabel}</span>
          {parked !== undefined ? <Figure units={parked} size="body" /> : <span>…</span>}
        </div>
      </div>
      {foot && <div className="pd-venue__foot">{foot}</div>}
    </section>
  );
}
