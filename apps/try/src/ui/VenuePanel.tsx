import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import { Id } from "./Id.tsx";
import "./venue.css";

export interface VenueLogLine {
  key: string;
  text: string;
  tx?: string;
}

/**
 * Where the pool's spare cash sits: the venue, its status in words (hatched when it isn't active),
 * what is parked there, the guardian's latest moves and, on the try page, the demo control.
 */
export function VenuePanel({ title, intro, pulse, name, id, state, statusWord, parkedLabel, parked, logTitle, log, empty, reading, control }: {
  title: string;
  intro: string;
  /** The Guardian agent's heartbeat. */
  pulse?: ReactNode;
  name: string;
  id: string;
  state?: "active" | "ice" | "frozen" | "setup";
  statusWord?: string;
  parkedLabel: string;
  parked?: bigint;
  /** Without a title there is no log. */
  logTitle?: string;
  log?: VenueLogLine[];
  empty?: string;
  reading: string;
  control?: ReactNode;
}) {
  return (
    <section className="pd-venue" aria-label={title}>
      <header className="pd-venue__head">
        <h3 className="pd-venue__title">{title}</h3>
        <p className="pd-venue__intro">{intro}</p>
      </header>
      {pulse}
      <div className="pd-venue__row">
        <div className="pd-venue__name">
          <span>{name}</span>
          <Id value={id} kind="contract" copy={false} />
        </div>
        {state ? (
          <span className={`pd-venue__status${state === "active" ? "" : " is-hatched"}`} aria-live="polite">
            {statusWord}
          </span>
        ) : (
          <span className="pd-venue__reading">{reading}</span>
        )}
        <div className="pd-venue__parked">
          <span className="pd-venue__label">{parkedLabel}</span>
          {parked !== undefined ? <Figure units={parked} size="body" /> : <span className="pd-venue__reading">…</span>}
        </div>
      </div>
      {logTitle && (
        <div className="pd-venue__log">
          <p className="pd-venue__label">{logTitle}</p>
          {log === undefined ? (
            <p className="pd-venue__reading">{reading}</p>
          ) : log.length === 0 ? (
            <p className="pd-venue__empty">{empty}</p>
          ) : (
            <ol className="pd-venue__lines">
              {log.map((l) => (
                <li key={l.key}>
                  <span>{l.text}</span>
                  {l.tx && <Id value={l.tx} kind="tx" copy={false} />}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
      {control && <div className="pd-venue__control">{control}</div>}
    </section>
  );
}
