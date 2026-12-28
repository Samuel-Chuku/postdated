import type { ReactNode } from "react";
import { Id } from "./Id.tsx";
import { useThemeChoice, type ThemeChoice } from "./theme.ts";
import "./shell.css";

/** The mark is the cheque's stub: an apricot ticket with a dotted perforation. On the field only. */
export function Wordmark({ label }: { label: string }) {
  return (
    <a className="pd-wordmark" href="/" aria-label={label}>
      <svg width="24" height="16" viewBox="0 0 24 16" aria-hidden="true">
        <rect width="24" height="16" rx="3" fill="var(--pd-signal)" />
        <path d="M7 2.5v11" stroke="var(--pd-field)" strokeWidth="1.25" strokeDasharray="1 2" />
      </svg>
      <span>Postdated</span>
    </a>
  );
}

/**
 * The try bar (S2): wordmark, "Step 4 of 8", the demo clock and the language, on the field; a 3 px progress
 * line under it. The menu sits beside the wordmark, or in a row under the bar where that is too narrow; the
 * row scrolls away, the bar stays. On a phone the clock moves under the page title, so the bar's items never overlap.
 */
export function TryBar({ home, nav, step, progress, clock, language }: { home: string; nav: ReactNode; step: string; progress: number; clock: ReactNode; language: ReactNode }) {
  return (
    <>
      <header className="pd-trybar pd-field">
        <div className="pd-trybar__inner">
          <div className="pd-trybar__left">
            <Wordmark label={home} />
            <div className="pd-trybar__nav">{nav}</div>
          </div>
          <p className="pd-trybar__step" aria-live="polite">{step}</p>
          <div className="pd-trybar__right">
            <div className="pd-trybar__clock">{clock}</div>
            {language}
          </div>
        </div>
        <div className="pd-trybar__track" aria-hidden="true">
          <span className="pd-trybar__fill" style={{ width: `${Math.max(0, Math.min(1, progress)) * 100}%` }} />
        </div>
      </header>
      <div className="pd-trybar__row pd-field">{nav}</div>
    </>
  );
}

/** Wordmark left; the demo clock, the language picker and (on the landing) Try it right. Nothing else. */
export function Header({ home, clock, language, action }: { home: string; clock: ReactNode; language: ReactNode; action?: ReactNode }) {
  return (
    <header className="pd-header">
      <div className="pd-header__inner">
        <Wordmark label={home} />
        <div className="pd-header__right">
          <div className="pd-header__clock">{clock}</div>
          {language}
          {action}
        </div>
      </div>
    </header>
  );
}

export function LanguagePicker<L extends string>({ label, value, options, onChange }: {
  label: string;
  value: L;
  options: { code: L; name: string }[];
  onChange: (l: L) => void;
}) {
  return (
    <label className="pd-lang">
      <span className="pd-visually-hidden">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as L)}>
        {options.map((o) => (
          <option key={o.code} value={o.code} lang={o.code}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Footer({ labels, contracts, github, film }: {
  labels: { testnet: string; github: string; film: string; contracts: string; theme: string; system: string; light: string; dark: string };
  contracts: { name: string; id: string; note?: string }[];
  github: string;
  film: string;
}) {
  const [choice, setChoice] = useThemeChoice();
  const themes: ThemeChoice[] = ["system", "light", "dark"];
  return (
    <footer className="pd-footer">
      <div className="pd-footer__inner">
        <div className="pd-footer__col">
          <p className="pd-footer__strong">{labels.testnet}</p>
          <p>
            <a href={github} target="_blank" rel="noreferrer">
              {labels.github} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
            </a>
          </p>
          <p>
            <a href={film} target="_blank" rel="noreferrer">
              {labels.film} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
            </a>
          </p>
        </div>
        <div className="pd-footer__col">
          <p className="pd-footer__strong">{labels.contracts}</p>
          <ul className="pd-footer__contracts">
            {contracts.map((c) => (
              <li key={c.name}>
                <span>{c.name}</span> <Id value={c.id} kind="contract" copy={false} />
                {c.note && <span className="pd-footer__note"> {c.note}</span>}
              </li>
            ))}
          </ul>
        </div>
        <div className="pd-footer__col">
          <p className="pd-footer__strong">{labels.theme}</p>
          <p className="pd-footer__themes" role="radiogroup" aria-label={labels.theme}>
            {themes.map((t, i) => (
              <span key={t}>
                {i > 0 && <span aria-hidden="true"> · </span>}
                <button type="button" role="radio" aria-checked={choice === t} className={`pd-footer__theme${choice === t ? " is-on" : ""}`} onClick={() => setChoice(t)}>
                  {labels[t]}
                </button>
              </span>
            ))}
          </p>
        </div>
      </div>
    </footer>
  );
}
