import type { ReactNode } from "react";
import "./list.css";

/** The context drawer (S1 right column). On a phone it is a full-screen sheet with Close. */
export function Drawer({ open, onClose, closeLabel, children, label }: { open: boolean; onClose: () => void; closeLabel: string; children: ReactNode; label: string }) {
  return (
    <aside className={`pd-drawer${open ? " is-open" : ""}`} aria-label={label}>
      <button type="button" className="pd-drawer__close" onClick={onClose}>
        {closeLabel}
      </button>
      {children}
    </aside>
  );
}
