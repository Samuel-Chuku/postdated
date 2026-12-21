import type { StepState } from "../../App.tsx";
import type { Refusal } from "../../lib/session.ts";
import { useI18n } from "../../i18n/index.tsx";

export function CancelStep(p: {
  chequeId?: string;
  state: StepState;
  refusal?: Refusal;
  stillOpen?: { open: boolean; holderIsReceiver: boolean };
  onAttempt: () => void;
}) {
  const { t } = useI18n();
  if (p.refusal) {
    return (
      <div className="refusal" role="status">
        <p className="refusal__head">
          <span className="refusal__word">{t("cancel.refused")}</span>
          <span className="mono refusal__code">{p.refusal.label}</span>
        </p>
        <p className="refusal__why">{p.refusal.name === "NotHolder" ? t("cancel.reason") : p.refusal.message}</p>
        <ul className="refusal__facts">
          <li>{t("cancel.how")}</li>
          {p.stillOpen && (
            <li>
              {p.stillOpen.open && p.stillOpen.holderIsReceiver ? t("cancel.stillOpen", { id: p.chequeId ?? "" }) : t("cancel.notOpen", { id: p.chequeId ?? "" })}
            </li>
          )}
        </ul>
      </div>
    );
  }
  const busy = p.state.state === "running";
  return (
    <>
      <p className="panel__lede">{t("cancel.lede")}</p>
      {p.state.state === "failed" && (
        <p className="note note--error" role="alert">
          {p.state.error}
        </p>
      )}
      <div className="panel__actions">
        <button type="button" className="btn btn--danger btn--lg" onClick={p.onAttempt} disabled={busy}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? t("cancel.running") : t("cancel.cta")}
          {!busy && (
            <svg className="btn__arrow" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M5 5l10 10M15 5 5 15" />
            </svg>
          )}
        </button>
        <span className="panel__hint">{t("cancel.hint")}</span>
      </div>
    </>
  );
}
