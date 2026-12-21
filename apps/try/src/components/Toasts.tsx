import { useI18n } from "../i18n/index.tsx";
import { TxLink } from "./TxLink.tsx";

export interface Toast {
  id: number;
  text: string;
  hash: string;
}

/** A confirmation slip for each transaction as it lands. */
export function Toasts({ items, onDismiss }: { items: Toast[]; onDismiss: (id: number) => void }) {
  const { t } = useI18n();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((x) => (
        <div key={x.id} className="toast">
          <span className="toast__mark" aria-hidden="true">
            <svg viewBox="0 0 16 16">
              <path d="M3.5 8.5l3 3 6-7" />
            </svg>
          </span>
          <span className="toast__body">
            <span className="toast__title">{t("toast.confirmed")}</span>
            <span className="toast__text">{x.text}</span>
          </span>
          <TxLink hash={x.hash} />
          <button type="button" className="toast__close" aria-label={t("toast.dismiss")} onClick={() => onDismiss(x.id)}>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M3 3l6 6M9 3 3 9" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}
