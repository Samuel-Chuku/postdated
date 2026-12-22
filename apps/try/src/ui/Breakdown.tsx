import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import "./breakdown.css";

/** A small ledger of figures that add up: the Quote, the saver's position. The last row is the total. */
export function Breakdown({ label, corner, rows, total, note }: {
  label: string;
  corner?: ReactNode;
  rows: { label: ReactNode; units?: bigint }[];
  total?: { label: ReactNode; units?: bigint };
  note?: ReactNode;
}) {
  return (
    <section className="pd-breakdown" aria-label={label}>
      {corner && <p className="pd-breakdown__corner">{corner}</p>}
      <dl className="pd-breakdown__rows">
        {rows.map((r, i) => (
          <div key={i} className="pd-breakdown__row">
            <dt>{r.label}</dt>
            <dd>{r.units !== undefined ? <Figure units={r.units} size="small" tab unit={false} /> : "—"}</dd>
          </div>
        ))}
        {total && (
          <div className="pd-breakdown__row pd-breakdown__row--total">
            <dt>{total.label}</dt>
            <dd>{total.units !== undefined ? <Figure units={total.units} size="body" tab /> : "—"}</dd>
          </div>
        )}
      </dl>
      {note && <p className="pd-breakdown__note">{note}</p>}
    </section>
  );
}
