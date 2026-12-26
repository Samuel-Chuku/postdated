import { Figure } from "./Figure.tsx";
import { Id } from "./Id.tsx";
import "./accounts.css";

export interface AccountCell {
  role: string;
  name: string;
  address?: string;
  units?: bigint;
  /** The balance changed in the last step: a 2px ink rule over the cell. */
  changed?: boolean;
  /** Shown where the balance goes before there is one. */
  empty: string;
}

/** Payer, Holder, Saver. The only place a balance is shown. */
export function AccountStrip({ label, cells, changedLabel }: { label: string; cells: AccountCell[]; changedLabel: string }) {
  return (
    <section className="pd-accounts" aria-label={label}>
      {cells.map((c) => (
        <div key={c.role} className={`pd-accounts__cell${c.changed ? " is-changed" : ""}`}>
          <div className="pd-accounts__who">
            <p className="pd-accounts__role">{c.role}</p>
            <p className="pd-accounts__name">{c.name}</p>
            {c.address && <Id value={c.address} kind="account" />}
          </div>
          <p className="pd-accounts__balance">
            {c.units !== undefined ? <Figure units={c.units} size="strip" /> : <span className="pd-accounts__empty">{c.empty}</span>}
            {c.changed && <span className="pd-visually-hidden">{changedLabel}</span>}
          </p>
        </div>
      ))}
    </section>
  );
}
