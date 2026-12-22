import type { ReactNode } from "react";
import "./button.css";

/**
 * Primary: the one action the step asks for. Secondary: a second action. Quiet: text only.
 * Busy keeps the idle label's width and says what is happening. Disabled always says why.
 */
export function Button({ kind = "primary", children, busy, busyLabel, disabled, reason, onClick, href, className = "" }: {
  kind?: "primary" | "secondary" | "quiet";
  children: ReactNode;
  busy?: boolean;
  busyLabel?: ReactNode;
  disabled?: boolean;
  /** Why it is disabled, shown under it. A disabled button with no reason is a bug. */
  reason?: ReactNode;
  onClick?: () => void;
  href?: string;
  className?: string;
}) {
  const off = disabled || busy;
  if (href) {
    return (
      <a className={`pd-btn pd-btn--${kind} ${className}`} href={href} target="_blank" rel="noreferrer">
        {children} <span className="pd-out" aria-hidden="true">{"↗\uFE0E"}</span>
      </a>
    );
  }
  return (
    <span className={`pd-btn-wrap ${className}`}>
      <button type="button" className={`pd-btn pd-btn--${kind}`} disabled={off} aria-busy={busy || undefined} onClick={onClick}>
        {/* Both labels share one grid cell, so the button keeps the wider one's width. */}
        <span className={busy ? "pd-btn__hidden" : ""}>{children}</span>
        {busyLabel !== undefined && <span className={busy ? "" : "pd-btn__hidden"} aria-hidden={!busy}>{busyLabel}</span>}
      </button>
      {disabled && !busy && reason && <span className="pd-btn__reason">{reason}</span>}
    </span>
  );
}
