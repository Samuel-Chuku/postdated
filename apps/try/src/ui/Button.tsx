import type { ReactNode } from "react";
import "./button.css";

/**
 * The ticket (B2): the only button shape in the product. Notched ends cut with a mask, so the focus ring
 * is drawn on the wrapper. Busy keeps the idle label's width and says what is happening; disabled says why.
 *   primary    on mist: the field green with light text (stays deep in dark mode)
 *   outline    on mist: a 1.5 px rule
 *   field      on the field: light with field text
 *   fieldline  on the field: an outline
 *   signal     the landing's closing button only
 *   quiet      a text button, no ticket
 */
export type ButtonKind = "primary" | "outline" | "field" | "fieldline" | "signal" | "quiet" | "secondary";

export function Button({ kind = "primary", size = "lg", children, busy, busyLabel, disabled, reason, onClick, href, external, arrow, block, className = "" }: {
  kind?: ButtonKind;
  /** lg 48 px (landing, try page); md 40 px (bars and drawers). */
  size?: "lg" | "md";
  children: ReactNode;
  busy?: boolean;
  busyLabel?: ReactNode;
  disabled?: boolean;
  /** Why it is disabled, shown under it. A disabled button with no reason is a bug. */
  reason?: ReactNode;
  onClick?: () => void;
  href?: string;
  /** Opens elsewhere: a trailing ↗ and a new tab. Defaults to true for http links. */
  external?: boolean;
  /** A trailing → that moves 4 px on hover. */
  arrow?: boolean;
  /** Full width (the phone's pinned bar). */
  block?: boolean;
  className?: string;
}) {
  const k = kind === "secondary" ? "outline" : kind;
  const off = disabled || busy;
  const out = external ?? (href ? /^https?:/.test(href) : false);
  const tail = out ? (
    <span className="pd-btn__tail pd-out" aria-hidden="true">{" ↗\uFE0E"}</span>
  ) : arrow ? (
    <span className="pd-btn__tail pd-btn__arrow" aria-hidden="true">{" →"}</span>
  ) : null;
  const wrap = `pd-btn-wrap${block ? " pd-btn-wrap--block" : ""} ${className}`;
  const shell = `pd-btn pd-btn--${k} pd-btn--${size}${block ? " pd-btn--block" : ""}`;
  if (href) {
    return (
      <span className={wrap}>
        <span className={shell}>
          <a className="pd-btn__face" href={href} {...(out ? { target: "_blank", rel: "noreferrer" } : {})}>
            <span>{children}</span>
            {tail}
          </a>
        </span>
      </span>
    );
  }
  return (
    <span className={wrap}>
      <span className={`${shell}${off ? " is-off" : ""}`}>
        <button type="button" className="pd-btn__face" disabled={off} aria-busy={busy || undefined} onClick={onClick}>
          {/* Both labels share one grid cell, so the button keeps the wider one's width. */}
          <span className="pd-btn__labels">
            <span className={busy ? "pd-btn__hidden" : ""}>{children}</span>
            {busyLabel !== undefined && <span className={busy ? "" : "pd-btn__hidden"} aria-hidden={!busy}>{busyLabel}</span>}
          </span>
          {tail}
        </button>
      </span>
      {disabled && !busy && reason && <span className="pd-btn__reason">{reason}</span>}
    </span>
  );
}
