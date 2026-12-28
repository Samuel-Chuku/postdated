// Setting up this tab's demo accounts, for the story and the Write page: both keep the same record, so one
// carries on where the other stopped.
import { DemoAccounts, newDemoSecrets, type DemoSecrets, type SetupEvent, type SetupStep } from "@postdated/sdk";
import { pd } from "./net.ts";
import { loadSession, saveSession, type Session } from "./session.ts";

/** The session after a setup step landed: its progress, and a receipt if this run sent a transaction. */
export function withSetupStep(s: Session, secrets: DemoSecrets, e: SetupEvent): Session {
  const amount = e.amount?.toString();
  return {
    ...s,
    secrets,
    progress: { ...s.progress, [e.step]: { hash: e.hash ?? "", amount } },
    receipts: e.hash ? [...(s.receipts ?? []), { kind: e.step, hash: e.hash, at: Date.now(), amount }] : s.receipts,
  };
}

/** Northwind can write cheques once it has its test USDC. */
export const payerReady = (s: Session) => !!s.secrets && !!s.progress["claim-payer"];

/** Runs the steps this tab still needs and saves each as it lands. Throws the first failure; run it again to resume. */
export async function setUpDemo(onStep: (step: SetupStep) => void): Promise<Session> {
  const start = loadSession();
  const secrets = start.secrets ?? newDemoSecrets();
  saveSession({ ...start, secrets });
  await new DemoAccounts(pd, secrets).setup((e) => {
    if (e.state === "running") onStep(e.step);
    if (e.state === "done") saveSession(withSetupStep(loadSession(), secrets, e));
  }, start.progress);
  return loadSession();
}
