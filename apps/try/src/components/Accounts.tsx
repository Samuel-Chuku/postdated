import { formatUsdc, type DemoAccounts, type Role, type SetupStep } from "@postdated/sdk";
import type { StepState } from "../App.tsx";
import { short } from "../lib/format.ts";
import { net } from "../lib/net.ts";
import { TxLink } from "./TxLink.tsx";

const ROLE_COPY: Record<Role, { title: string; job: string }> = {
  payer: { title: "Payer", job: "Owes an invoice due in 30 days and writes the cheque." },
  receiver: { title: "Receiver", job: "Holds the cheque. Can wait, or cash it early." },
  saver: { title: "Saver", job: "Funds early cash-outs and earns the discount." },
};

const STEP_COPY: Record<SetupStep, string> = {
  fund: "Friendbot sends the payer test XLM",
  open: "The payer opens the other two; all three trust USDC",
  "claim-payer": "The payer takes 2,500 test USDC from the tap",
  "claim-saver": "The saver takes 2,500 test USDC from the tap",
};

function Mark({ state }: { state: StepState["state"] }) {
  return <span className={`mark mark--${state}`} aria-hidden="true" />;
}

export function Accounts(p: {
  demo?: DemoAccounts;
  balances: Partial<Record<Role, bigint>>;
  steps: Record<SetupStep, StepState>;
  running: boolean;
  failed?: string;
  done: boolean;
  onOpen: () => void;
}) {
  const started = Object.values(p.steps).some((s) => s.state !== "idle");
  return (
    <div className="accounts">
      <ul className="people">
        {(Object.keys(ROLE_COPY) as Role[]).map((role) => {
          const address = p.demo?.address(role);
          const bal = p.balances[role];
          return (
            <li key={role} className={`person person--${role}${address ? " person--open" : ""}`}>
              <span className="person__role">{ROLE_COPY[role].title}</span>
              <p className="person__job">{ROLE_COPY[role].job}</p>
              <div className="person__foot">
                {address ? (
                  <a className="mono person__addr" href={`${net.explorer}/account/${address}`} target="_blank" rel="noreferrer" title={address}>
                    {short(address, 4)}
                  </a>
                ) : (
                  <span className="mono person__addr person__addr--none">no account yet</span>
                )}
                <span className="mono person__bal">
                  {bal !== undefined ? formatUsdc(bal) : "–"} <small>USDC</small>
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {started && (
        <ol className="checklist" aria-live="polite">
          {(Object.keys(STEP_COPY) as SetupStep[]).map((s) => (
            <li key={s} className={`check check--${p.steps[s].state}`}>
              <Mark state={p.steps[s].state} />
              <span>{STEP_COPY[s]}</span>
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

      {!p.done && (
        <div className="actions">
          <button type="button" className="btn btn--primary" onClick={p.onOpen} disabled={p.running}>
            {p.running ? "Opening accounts…" : p.failed ? "Try again" : "Open three accounts"}
          </button>
          <span className="actions__hint">{p.failed ? "Picks up where it stopped." : "Four testnet transactions, about 15 seconds."}</span>
        </div>
      )}
    </div>
  );
}
