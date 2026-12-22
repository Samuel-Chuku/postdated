import type { ReactNode } from "react";
import { Id } from "./Id.tsx";
import { useThemeChoice, type ThemeChoice } from "./theme.ts";
import "./shell.css";

export function Wordmark({ label }: { label: string }) {
  return (
    <a className="pd-wordmark" href="/" aria-label={label}>
      <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden="true" fill="none" stroke="currentColor">
        <rect x="0.5" y="0.5" width="19" height="11" rx="1" />
        <path d="M6 1.5v9" strokeDasharray="1 2" />
      </svg>
      <span>Postdated</span>
    </a>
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

export function Footer({ labels, contracts, github }: {
  labels: { testnet: string; github: string; contracts: string; theme: string; system: string; light: string; dark: string };
  contracts: { name: string; id: string; note?: string }[];
  github: string;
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
