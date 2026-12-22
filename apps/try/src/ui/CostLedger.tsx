import "./costs.css";

export interface CostRow {
  id: string;
  name: string;
  cost: string;
  yearlyPct: number;
  ours?: boolean;
  source: { label: string; url: string | null };
}

/** Ways of getting paid early, with what each costs a year. Alternatives hatched; ours solid ink. */
export function CostLedger({ rows, scaleMaxPct, pct, label }: { rows: CostRow[]; scaleMaxPct: number; pct: (n: number) => string; label: string }) {
  return (
    <table className="pd-costs" aria-label={label}>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className={r.ours ? "is-ours" : ""}>
            <th scope="row">
              <span className="pd-costs__name">{r.name}</span>
              <span className="pd-costs__cost">{r.cost}</span>
            </th>
            <td className="pd-costs__barcell" aria-hidden="true">
              <span className="pd-costs__bar" style={{ width: `${Math.min(100, (r.yearlyPct / scaleMaxPct) * 100)}%` }} />
            </td>
            <td className="pd-costs__pct pd-tab">{pct(r.yearlyPct)}</td>
            <td className="pd-costs__src">
              {r.source.url ? (
                <a href={r.source.url} target="_blank" rel="noreferrer">
                  {r.source.label} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
                </a>
              ) : (
                r.source.label
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
