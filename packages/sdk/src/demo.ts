// Three throwaway testnet accounts for trying the protocol without a wallet:
// a payer who writes a cheque, a receiver who holds it, and a saver who funds early cash-outs.
//
// Setup is four steps and resumable: each step checks chain state before acting,
// so a retry after a timeout never double-funds or double-claims.
//   fund         Friendbot funds the payer with test XLM
//   open         one transaction: the payer creates the receiver and saver,
//                and all three add a USDC trustline
//   claim-payer  the payer takes its test USDC from the tap
//   claim-saver  the saver takes its test USDC from the tap
import { Keypair } from "@stellar/stellar-sdk";
import type { Postdated } from "./client.ts";
import { PostdatedError, toPostdatedError } from "./errors.ts";

export type Role = "payer" | "receiver" | "saver";
export const ROLES: Role[] = ["payer", "receiver", "saver"];
export type SetupStep = "fund" | "open" | "claim-payer" | "claim-saver";
export const SETUP_STEPS: SetupStep[] = ["fund", "open", "claim-payer", "claim-saver"];

/** Secret keys of the three accounts. Testnet only; keep them in the visitor's tab. */
export type DemoSecrets = Record<Role, string>;

export interface SetupEvent {
  step: SetupStep;
  state: "running" | "done" | "failed";
  /** Transaction hash once done ("" if the step was already done on chain before this run). */
  hash?: string;
  /** USDC units granted, for claim steps. */
  amount?: bigint;
  error?: PostdatedError;
}

export type SetupProgress = Partial<Record<SetupStep, { hash: string; amount?: string }>>;

export function newDemoSecrets(): DemoSecrets {
  return { payer: Keypair.random().secret(), receiver: Keypair.random().secret(), saver: Keypair.random().secret() };
}

// ---- Cash now -----------------------------------------------------------
// Two steps, resumable like setup:
//   deposit  the saver puts its whole USDC balance into the pool (skipped once it holds shares)
//   cash     the receiver sells the cheque to the pool at a fresh quote
export type CashStep = "deposit" | "cash";
export const CASH_STEPS: CashStep[] = ["deposit", "cash"];

export interface CashEvent {
  step: CashStep;
  state: "running" | "done" | "failed";
  hash?: string;
  /** deposit: USDC put in; cash: USDC paid to the receiver. */
  amount?: bigint;
  error?: PostdatedError;
}

export type CashProgress = Partial<Record<CashStep, { hash: string; amount?: string }>>;

export class DemoAccounts {
  readonly keys: Record<Role, Keypair>;

  constructor(
    readonly pd: Postdated,
    secrets: DemoSecrets,
  ) {
    this.keys = {
      payer: Keypair.fromSecret(secrets.payer),
      receiver: Keypair.fromSecret(secrets.receiver),
      saver: Keypair.fromSecret(secrets.saver),
    };
  }

  address(role: Role): string {
    return this.keys[role].publicKey();
  }

  /**
   * Run every step not yet in `progress`, reporting each as it starts and lands.
   * Returns the updated progress; throws the first failure after reporting it.
   */
  async setup(onEvent: (e: SetupEvent) => void, progress: SetupProgress = {}): Promise<SetupProgress> {
    const out: SetupProgress = { ...progress };
    const step = async (id: SetupStep, run: () => Promise<{ hash: string; amount?: bigint }>) => {
      if (out[id]) return;
      onEvent({ step: id, state: "running" });
      try {
        const r = await run();
        out[id] = { hash: r.hash, amount: r.amount?.toString() };
        onEvent({ step: id, state: "done", hash: r.hash, amount: r.amount });
      } catch (e) {
        const error = toPostdatedError(id.startsWith("claim") ? "tap" : undefined, e);
        onEvent({ step: id, state: "failed", error });
        throw error;
      }
    };
    const { payer, receiver, saver } = this.keys;

    await step("fund", async () => {
      if (await this.pd.accountExists(payer.publicKey())) return { hash: "" };
      return { hash: await this.pd.friendbot(payer.publicKey()) };
    });
    await step("open", async () => {
      if (await this.pd.accountExists(receiver.publicKey())) return { hash: "" };
      return { hash: await this.pd.openWithTrustlines(payer, [receiver, saver]) };
    });
    const claim = (who: Keypair) => async () => {
      try {
        const r = await this.pd.claim(who);
        return { hash: r.hash, amount: r.value };
      } catch (e) {
        // A claim that landed but timed out on our side shows up as AlreadyClaimed on retry.
        if (e instanceof PostdatedError && e.errorName === "AlreadyClaimed") {
          return { hash: "", amount: await this.pd.usdcBalance(who.publicKey()) };
        }
        throw e;
      }
    };
    const claims = await Promise.allSettled([step("claim-payer", claim(payer)), step("claim-saver", claim(saver))]);
    const failed = claims.find((c): c is PromiseRejectedResult => c.status === "rejected");
    if (failed) throw failed.reason;
    return out;
  }

  /**
   * Cash cheque `id` early for the receiver: the saver funds the pool first if it hasn't yet.
   * Reports each step as it starts and lands; throws the first failure after reporting it.
   */
  async cashNow(id: bigint, onEvent: (e: CashEvent) => void, progress: CashProgress = {}): Promise<CashProgress> {
    const out: CashProgress = { ...progress };
    const { receiver, saver } = this.keys;
    const step = async (s: CashStep, run: () => Promise<{ hash: string; amount?: bigint }>) => {
      if (out[s]) return;
      onEvent({ step: s, state: "running" });
      try {
        const r = await run();
        out[s] = { hash: r.hash, amount: r.amount?.toString() };
        onEvent({ step: s, state: "done", hash: r.hash, amount: r.amount });
      } catch (e) {
        const error = toPostdatedError("pool", e);
        onEvent({ step: s, state: "failed", error });
        throw error;
      }
    };

    await step("deposit", async () => {
      if ((await this.pd.sharesOf(saver.publicKey())) > 0n) return { hash: "" };
      const amount = await this.pd.usdcBalance(saver.publicKey());
      if (amount <= 0n) throw new PostdatedError("The saver has no USDC to put in the pool.", "funding");
      return { hash: (await this.pd.deposit(saver, amount)).hash, amount };
    });
    await step("cash", async () => {
      // Already sold (a send that landed but timed out here): the pool is the holder now.
      const c = await this.pd.getCheque(id);
      if (c.holder === this.pd.net.contracts.pool) return { hash: "" };
      const q = await this.pd.quote(id);
      const r = await this.pd.cashNow(receiver, id, q.price);
      return { hash: r.hash, amount: r.value };
    });
    return out;
  }
}
