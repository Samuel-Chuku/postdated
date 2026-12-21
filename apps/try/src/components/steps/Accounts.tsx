import { SETUP_STEPS, type SetupStep } from "@postdated/sdk";
import type { StepState } from "../../App.tsx";
import { useI18n, type Key } from "../../i18n/index.tsx";
import { TxLink } from "../TxLink.tsx";

export function AccountsStep(p: { steps: Record<SetupStep, StepState>; running: boolean; failed?: string; onOpen: () => void }) {
  const { t } = useI18n();
  const started = SETUP_STEPS.some((s) => p.steps[s].state !== "idle");
  return (
    <>
      <p className="panel__lede">{t("accounts.lede")}</p>

      {started && (
        <ol className="checklist" aria-live="polite">
          {SETUP_STEPS.map((s) => (
            <li key={s} className={`check check--${p.steps[s].state}`}>
              <span className="check__mark" aria-hidden="true" />
              <span className="check__text">{t(`setup.${s}` as Key)}</span>
              {p.steps[s].state === "done" && <TxLink hash={p.steps[s].hash ?? ""} />}
            </li>
          ))}
        </ol>
      )}

      {p.failed && (
        <p className="note note--error" role="alert">
          {p.failed}
        </p>
      )}

      <div className="panel__actions">
        <button type="button" className="btn btn--primary btn--lg" onClick={p.onOpen} disabled={p.running}>
          {p.running && <span className="spinner" aria-hidden="true" />}
          {p.running ? t("accounts.running") : p.failed ? t("accounts.retry") : t("accounts.cta")}
          {!p.running && <Arrow />}
        </button>
        <span className="panel__hint">{p.failed ? t("accounts.retryHint") : t("accounts.hint")}</span>
      </div>
    </>
  );
}

export function Arrow() {
  return (
    <svg className="btn__arrow" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 10h11M11 5.5 15.5 10 11 14.5" />
    </svg>
  );
}
