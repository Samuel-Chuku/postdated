import { TxLink } from "./TxLink.tsx";

export interface Receipt {
  label: string;
  hash: string;
  url: string;
  at?: number;
  deploy?: boolean;
}

export function Receipts({ items }: { items: Receipt[] }) {
  const mine = items.filter((r) => !r.deploy);
  const deploys = items.filter((r) => r.deploy);
  return (
    <section className="receipts" aria-labelledby="receipts-title">
      <header className="receipts__head">
        <h2 id="receipts-title">Receipts</h2>
        <span className="muted">every transaction, on stellar.expert</span>
      </header>
      <ol className="receipts__list" aria-live="polite">
        {mine.map((r) => (
          <li key={r.hash} className="receipt receipt--new">
            <span className="receipt__label">{r.label}</span>
            <TxLink hash={r.hash} />
          </li>
        ))}
        {mine.length === 0 && <li className="receipt receipt--hint">Your transactions land here as they confirm, about five seconds each.</li>}
        {deploys.map((r) => (
          <li key={r.hash} className="receipt receipt--deploy">
            <span className="receipt__label">{r.label}</span>
            <TxLink hash={r.hash} />
          </li>
        ))}
      </ol>
    </section>
  );
}
