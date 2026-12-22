import { useState } from "react";
import { Figure } from "./Figure.tsx";
import { Id } from "./Id.tsx";
import "./ledger.css";

export interface LedgerRow {
  key: string;
  day?: number;
  who: string;
  action: string;
  /** Signed, from the point of view of Who. */
  units?: bigint;
  tx?: string;
  refused?: boolean;
}

/** The only activity list on the screen. Newest first, eight rows, then Show all. */
export function Ledger({ rows, labels }: {
  rows: LedgerRow[];
  labels: { title: string; day: string; who: string; action: string; amount: string; tx: string; empty: string; simulated: string; earlier: string; showAll: (n: number) => string; showFewer: string };
}) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <section className="pd-ledger" aria-label={labels.title}>
      <h2 className="pd-ledger__title">{labels.title}</h2>
      {rows.length === 0 ? (
        <p className="pd-ledger__empty">{labels.empty}</p>
      ) : (
        <table className="pd-ledger__table">
          <thead>
            <tr>
              <th scope="col" className="pd-ledger__day">{labels.day}</th>
              <th scope="col">{labels.who}</th>
              <th scope="col">{labels.action}</th>
              <th scope="col" className="pd-ledger__num">{labels.amount}</th>
              <th scope="col" className="pd-ledger__num">{labels.tx}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.key}>
                <td className="pd-ledger__day">{r.day ?? "—"}</td>
                <td className="pd-ledger__who">{r.who}</td>
                <td className="pd-ledger__action">
                  {r.refused && <span className="pd-ledger__hatch" aria-hidden="true" />}
                  {r.action}
                </td>
                <td className="pd-ledger__num pd-ledger__amount">
                  {r.units !== undefined ? <Figure units={r.units} size="small" tab unit={false} exactTitle /> : ""}
                </td>
                <td className="pd-ledger__num pd-ledger__tx">
                  {r.refused ? <span className="pd-ledger__muted">{labels.simulated}</span> : r.tx ? <Id value={r.tx} kind="tx" copy={false} /> : <span className="pd-ledger__muted">{labels.earlier}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > 8 && (
        <button type="button" className="pd-btn pd-btn--quiet pd-ledger__more" onClick={() => setAll((a) => !a)}>
          {all ? labels.showFewer : labels.showAll(rows.length)}
        </button>
      )}
    </section>
  );
}
