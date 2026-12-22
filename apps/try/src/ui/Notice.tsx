import type { ReactNode } from "react";
import "./notice.css";

/** Status in the region it concerns. Never a toast, never a modal, never an alarm colour. */
export function Notice({ kind, title, children, foot, action }: {
  kind: "pending" | "refused" | "failed" | "info";
  title?: ReactNode;
  children?: ReactNode;
  foot?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`pd-notice pd-notice--${kind}`} role={kind === "failed" || kind === "refused" ? "alert" : "status"}>
      {title && <p className="pd-notice__title">{title}</p>}
      {children && <div className="pd-notice__body">{children}</div>}
      {action && <div className="pd-notice__action">{action}</div>}
      {foot && <p className="pd-notice__foot">{foot}</p>}
    </div>
  );
}
