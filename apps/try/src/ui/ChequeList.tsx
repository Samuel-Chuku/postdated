import { Figure } from "./Figure.tsx";
import "./list.css";

export type ChipKind = "move" | "locked" | "held" | "paid" | "returned";

export interface ChequeListRow {
  id: string;
  /** The cheque's own page. */
  href: string;
  counterparty: string;
  sub: string;
  units: bigint;
  /** Locked behind this cheque, with its write tx known: the amount takes the lock colour. */
  locked: boolean;
  chip: ChipKind;
  chipLabel: string;
}

/** The cheque list: tabs for Open, Paid and All; rows never wrap; each opens its cheque's page. */
export function ChequeList({ title, tabs, tab, onTab, rows, onOpen, empty, status, note }: {
  title: string;
  tabs: { id: string; label: string; count: number }[];
  tab: string;
  onTab: (id: string) => void;
  rows: ChequeListRow[];
  /** A plain click, handled in place; the row is a real link for everything else. */
  onOpen: (id: string) => void;
  empty: string;
  /** Loading or failed: shown in place of the rows. */
  status?: React.ReactNode;
  /** A line under the rows, while more are being read. */
  note?: string;
}) {
  return (
    <section className="pd-list" aria-label={title}>
      <header className="pd-list__head">
        <h2 className="pd-list__title">{title}</h2>
        <div className="pd-list__tabs" role="tablist">
          {tabs.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === tab} className={`pd-list__tab${x.id === tab ? " is-on" : ""}`} onClick={() => onTab(x.id)}>
              {x.label} {x.count}
            </button>
          ))}
        </div>
      </header>
      {status ? (
        <div className="pd-list__status">{status}</div>
      ) : rows.length === 0 ? (
        <p className="pd-list__status">{empty}</p>
      ) : (
        <ol className="pd-list__rows">
          {rows.map((r) => (
            <li key={r.id}>
              <a
                className="pd-list__row"
                href={r.href}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  onOpen(r.id);
                }}
              >
                <span className="pd-list__no">{r.id.padStart(4, "0")}</span>
                <span className="pd-list__who">
                  <span className="pd-list__name" title={r.counterparty}>{r.counterparty}</span>
                  <span className="pd-list__sub" title={r.sub}>{r.sub}</span>
                </span>
                <span className={`pd-list__amount${r.locked ? " is-locked" : ""}`}>
                  <Figure units={r.units} size="list" tab unit={false} />
                </span>
                <span className="pd-list__chipcell">
                  <span className={`pd-list__chip pd-list__chip--${r.chip}`}>{r.chipLabel}</span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
      {note && !status && <p className="pd-list__note">{note}</p>}
    </section>
  );
}
