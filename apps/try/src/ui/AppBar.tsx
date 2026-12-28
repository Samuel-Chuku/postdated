import type { ReactNode } from "react";
import { Button } from "./Button.tsx";
import { Wordmark } from "./Shell.tsx";
import "./appbar.css";

export type AppRole = "payer" | "holder" | "saver" | "guardian";

/**
 * The app bar (S1): wordmark, the role switch, the environment chip that never disappears, and
 * "Run the whole story". A field band fades into the page under it.
 */
export function AppBar({ home, env, run, role, roles, roleLabel, onRole, language, wallet, nav, navLabel }: {
  home: string;
  /** The app's pages; the current one is marked. */
  nav?: { href: string; label: string; current?: boolean }[];
  navLabel?: string;
  env: string;
  run: string;
  role?: AppRole;
  /** Without a try session there is no role to switch. */
  roles?: { id: AppRole; label: string }[];
  roleLabel: string;
  onRole?: (r: AppRole) => void;
  language?: ReactNode;
  /** The Connect wallet button, while none is connected. */
  wallet?: ReactNode;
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
  const links = nav && (
    <nav className="pd-appnav" aria-label={navLabel}>
      {nav.map((n) => (
        <a key={n.href} href={n.href} className={`pd-appnav__link${n.current ? " is-on" : ""}`} aria-current={n.current ? "page" : undefined}>
          {n.label}
        </a>
      ))}
    </nav>
  );
  return (
    <>
      <header className="pd-appbar pd-field">
        <Wordmark label={home} />
        <div className="pd-appbar__switch">{switcher}</div>
        <span className="pd-appbar__env">{env}</span>
        <div className="pd-appbar__nav">{links}</div>
        <div className="pd-appbar__right">
          {language}
          {wallet && <span className="pd-appbar__wallet">{wallet}</span>}
          <Button kind="field" size="md" href="/try" arrow className="pd-appbar__run">
            {run}
          </Button>
        </div>
      </header>
      <div className="pd-appbar__band pd-field" aria-hidden="true" />
      {(switcher || links) && (
        <div className="pd-appbar__phone">
          {links}
          {switcher}
        </div>
      )}
    </>
  );
}

/** Live line: a breathing dot and "Live · testnet · day 12 · 1 day = 4 s". Doubles as the demo clock. */
export function LiveLine({ text, live }: { text: string; live: boolean }) {
  return <p className={`pd-live${live ? " is-live" : ""}`}>{text}</p>;
}
