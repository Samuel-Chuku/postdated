import { Check } from "lucide-react";
import { Id } from "./Id.tsx";
import "./bank.css";

export interface BankLine {
  text: string;
  done: boolean;
  /** The payment, once it landed. */
  tx?: string;
}

/**
 * The bank withdrawal and the safety drill, one line per stage: done, the one under way ("…"), and those still
 * to come. `ticks` swaps a finished line's number for a tick.
 */
export function BankStatus({ label, note, lines, running, ticks }: { label: string; note?: string; lines: BankLine[]; running: boolean; ticks?: boolean }) {
  const next = lines.findIndex((l) => !l.done);
  return (
    <section className="pd-bank" aria-label={label}>
      {note && <p className="pd-bank__note">{note}</p>}
      <ol className="pd-bank__lines" aria-live="polite">
        {lines.map((l, i) => (
          <li key={i} className={`pd-bank__line${l.done || i === next ? "" : " is-later"}`} aria-current={i === next && running ? "step" : undefined}>
            <span className="pd-bank__n">{ticks && l.done ? <Check size={14} strokeWidth={2.5} aria-hidden="true" /> : i + 1}</span>
            <span>
              {l.text}
              {i === next && running ? "…" : ""}
              {l.tx && (
                <>
                  {" · "}
                  <Id value={l.tx} kind="tx" copy={false} />
                </>
              )}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
