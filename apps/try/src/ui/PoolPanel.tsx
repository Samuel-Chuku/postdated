import type { ReactNode } from "react";
import { Figure } from "./Figure.tsx";
import "./pool.css";

export interface PoolStat {
  label: string;
  units?: bigint;
  help?: ReactNode;
  /** USDC locked behind cheques the ladder links: the one place the lock colour may appear here. */
  locked?: boolean;
}

/** The Cash now pool: three figures, then whatever the page adds under them (the ladder). */
export function PoolPanel({ title, rate, stats, children, reading }: {
  title: string;
  rate?: string;
  stats: PoolStat[];
  children?: ReactNode;
  reading?: string;
}) {
  return (
    <section className="pd-pool" aria-label={title}>
      <header className="pd-pool__head">
        <h3 className="pd-pool__title">{title}</h3>
        {rate && <p className="pd-pool__rate">{rate}</p>}
      </header>
      <dl className="pd-pool__stats">
        {stats.map((s) => (
          <div key={s.label} className={`pd-pool__stat${s.locked ? " is-locked" : ""}`}>
            <dt>{s.label}</dt>
            <dd>{s.units !== undefined ? <Figure units={s.units} size="stat" /> : <span className="pd-pool__reading">{reading}</span>}</dd>
            {s.help && <dd className="pd-pool__help">{s.help}</dd>}
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}
