import type { ReactNode } from "react";
import { Button } from "./Button.tsx";
import { Wordmark } from "./Shell.tsx";
import "./appbar.css";

export type AppRole = "payer" | "holder" | "saver" | "guardian";

/**
 * The app bar (S1): wordmark, the role switch, the environment chip that never disappears, and
 * "Run the whole story". A field band fades into the page under it.
 */
export function AppBar({ home, env, run, role, roles, roleLabel, onRole, language }: {
  home: string;
  env: string;
  run: string;
  role?: AppRole;
  /** Without a try session there is no role to switch. */
  roles?: { id: AppRole; label: string }[];
  roleLabel: string;
  onRole?: (r: AppRole) => void;
  language?: ReactNode;
}) {
  const switcher = roles && role && onRole && (
    <div className="pd-roles" role="radiogroup" aria-label={roleLabel}>
      {roles.map((r) => (
        <button key={r.id} type="button" role="radio" aria-checked={r.id === role} className={`pd-roles__seg${r.id === role ? " is-on" : ""}`} onClick={() => onRole(r.id)}>
          {r.label}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <header className="pd-appbar pd-field">
        <Wordmark label={home} />
        <div className="pd-appbar__switch">{switcher}</div>
        <span className="pd-appbar__env">{env}</span>
        <div className="pd-appbar__right">
          {language}
          <Button kind="field" size="md" href="/try" arrow>
            {run}
          </Button>
        </div>
      </header>
      <div className="pd-appbar__band pd-field" aria-hidden="true" />
      {switcher && <div className="pd-appbar__phone">{switcher}</div>}
    </>
  );
}

/** Live line: a breathing dot and "Live · testnet · day 12 · 1 day = 4 s". Doubles as the demo clock. */
export function LiveLine({ text, live }: { text: string; live: boolean }) {
  return <p className={`pd-live${live ? " is-live" : ""}`}>{text}</p>;
}
