import type { StepState } from "../App.tsx";
import type { Refusal } from "../lib/session.ts";

export function CancelAttempt(p: {
  chequeId?: string;
  state: StepState;
  refusal?: Refusal;
  stillOpen?: { open: boolean; holderIsReceiver: boolean };
  onAttempt: () => void;
  disabled: boolean;
}) {
  if (p.refusal) {
    return (
      <div className="refusal" role="status">
        <p className="refusal__head">
          <span className="refusal__word">Refused</span>
          <span className="mono refusal__code">{p.refusal.label}</span>
        </p>
        <p>{p.refusal.message}</p>
        <p className="muted">
          The live contract refused the payer's signed request in simulation, so nothing was sent and no fee was paid.
          {p.stillOpen
            ? p.stillOpen.open && p.stillOpen.holderIsReceiver
              ? ` Read back from the chain: cheque No. ${p.chequeId} is still open and held by the receiver.`
              : ` Read back from the chain: cheque No. ${p.chequeId} is no longer open.`
            : ""}
        </p>
      </div>
    );
  }
  return (
    <div className="cancel">
      <p className="chapter__text">
        The payer has second thoughts. The cheque contract has no cancel, and only the holder can release a cheque. Ask it anyway, signed with the
        payer's key.
      </p>
      {p.state.state === "failed" && (
        <p className="note note--error" role="alert">
          {p.state.error}
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn btn--danger" onClick={p.onAttempt} disabled={p.disabled || p.state.state === "running"}>
          {p.state.state === "running" ? "Asking the contract…" : "Cancel the cheque, as the payer"}
        </button>
        <span className="actions__hint">{p.disabled ? "Write the cheque first." : "Nothing is sent if the contract refuses."}</span>
      </div>
    </div>
  );
}
