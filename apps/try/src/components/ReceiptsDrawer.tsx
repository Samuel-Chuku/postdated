import { useEffect, useRef } from "react";
import { useI18n } from "../i18n/index.tsx";
import { TxLink } from "./TxLink.tsx";

export interface Receipt {
  text: string;
  hash: string;
  at?: number;
}

/** Every transaction of this visit, plus the contracts' deploys, in a side sheet. */
export function ReceiptsDrawer({ open, onClose, mine, deploys }: { open: boolean; onClose: () => void; mine: Receipt[]; deploys: Receipt[] }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="drawer-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="drawer__sheet">
        <header className="drawer__head">
          <div>
            <h2 id="drawer-title" className="drawer__title">
              {t("receipts.title")}
            </h2>
            <p className="drawer__sub">{t("receipts.sub")}</p>
          </div>
          <button type="button" className="icon-btn" aria-label={t("receipts.close")} onClick={onClose}>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 3l6 6M9 3 3 9" />
            </svg>
          </button>
        </header>

        <h3 className="drawer__group">{t("receipts.yours")}</h3>
        <ol className="ledger">
          {mine.length === 0 && <li className="ledger__empty">{t("receipts.empty")}</li>}
          {mine.map((r) => (
            <li key={r.hash} className="ledger__row">
              <span className="ledger__text">{r.text}</span>
              <span className="ledger__lead" aria-hidden="true" />
              <TxLink hash={r.hash} />
            </li>
          ))}
        </ol>

        <h3 className="drawer__group">{t("receipts.deploys")}</h3>
        <ol className="ledger ledger--quiet">
          {deploys.map((r) => (
            <li key={r.hash} className="ledger__row">
              <span className="ledger__text">{r.text}</span>
              <span className="ledger__lead" aria-hidden="true" />
              <TxLink hash={r.hash} />
            </li>
          ))}
        </ol>
      </div>
    </dialog>
  );
}
