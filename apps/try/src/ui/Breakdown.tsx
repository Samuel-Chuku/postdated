import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import "./breakdown.css";

/**
 * The quote and the saver's position: rows of figures that add up, then the result row.
 * The Cash now quote shows its result at 44 px (`big`); the saver's position at 22 px.
 */
export function Breakdown({ label, corner, rows, total, note, big }: {
  label: string;
  corner?: ReactNode;
  rows: { label: ReactNode; units?: bigint }[];
  total?: { label: ReactNode; units?: bigint };
  note?: ReactNode;
  big?: boolean;
}) {
  return (
    <section className="pd-breakdown" aria-label={label}>
      {corner && <p className="pd-breakdown__corner">{corner}</p>}
      <dl className="pd-breakdown__rows">
        {rows.map((r, i) => (
          <div key={i} className="pd-breakdown__row">
            <dt>{r.label}</dt>
            <dd>{r.units !== undefined ? <Figure units={r.units} size="body" tab unit={false} /> : "—"}</dd>
          </div>
        ))}
        {total && (
          <div className="pd-breakdown__row pd-breakdown__row--total">
            <dt>{total.label}</dt>
            <dd>{total.units !== undefined ? <Figure units={total.units} size={big ? "quote" : "strip"} tab /> : "—"}</dd>
          </div>
        )}
      </dl>
      {note && <p className="pd-breakdown__note">{note}</p>}
    </section>
  );
}
