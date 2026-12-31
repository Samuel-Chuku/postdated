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
import { Status, type Postdated } from "./client.ts";
import { PostdatedError, toPostdatedError } from "./errors.ts";

export type Role = "payer" | "receiver" | "saver";
export const ROLES: Role[] = ["payer", "receiver", "saver"];
export type SetupStep = "fund" | "open" | "claim-payer" | "claim-saver";
/**
 * XLM each of the holder and saver starts with, out of the payer's 10,000 from Friendbot. Pool calls that
 * create a storage entry pay rent up front, and testnet rent can reach about 60 XLM for one deposit.
 */
export const DEMO_ACCOUNT_XLM = "1000";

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

// ---- Settle -------------------------------------------------------------
// One step once the cheque is due. Anyone may settle; it always pays the current holder.
// A pool-held cheque settles through the pool so its books move with it.
export interface SettleEvent {
  state: "running" | "done" | "failed";
  result?: SettleResult;
  error?: PostdatedError;
}

export interface SettleResult {
  /** "" when it was already settled on chain (by the keeper or the pool's own sweep). */
  hash: string;
  /** Who the face amount went to. */
  holder: "pool" | "receiver" | "saver";
  /** USDC units paid. */
  amount: string;
  /** Pool-held only: face minus what the pool paid for it, when still known. */
  gain?: string;
}

// ---- Withdraw -----------------------------------------------------------
// The saver burns all its shares for their value now. Skipped once it holds none.
export interface WithdrawEvent {
  state: "running" | "done" | "failed";
  result?: WithdrawResult;
  error?: PostdatedError;
}

export interface WithdrawResult {
  /** "" when the saver already held no shares (an earlier send landed). */
  hash: string;
  shares: string;
  /** USDC units paid to the saver; unknown when nothing was sent here. */
  amount?: string;
}

/** Pool sweeps tried before giving up; each settles up to 20 overdue cheques, oldest first. */
const SETTLE_SWEEPS = 5;
/** Reads after a sweep, this far apart: a testnet node can be a ledger behind the one that took the transaction. */
const SETTLE_READS = 4;
const SETTLE_READ_MS = 1_500;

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
      return { hash: await this.pd.openWithTrustlines(payer, [receiver, saver], DEMO_ACCOUNT_XLM) };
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
   * Cash cheque `id` early for its holder, the receiver unless said: the saver funds the pool first if it hasn't yet.
   * Reports each step as it starts and lands; throws the first failure after reporting it.
   */
  async cashNow(id: bigint, onEvent: (e: CashEvent) => void, progress: CashProgress = {}, holder: "receiver" | "saver" = "receiver"): Promise<CashProgress> {
    const out: CashProgress = { ...progress };
    const { saver } = this.keys;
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
      const r = await this.pd.cashNow(this.keys[holder], id, q.price);
      return { hash: r.hash, amount: r.value };
    });
    return out;
  }

  /**
   * Settle cheque `id` once it is due. Skips the send if it is already settled.
   * Reports the step as it starts and lands; throws after reporting a failure.
   */
  async settle(id: bigint, onEvent: (e: SettleEvent) => void): Promise<SettleResult> {
    onEvent({ state: "running" });
    try {
      const result = await this.settleOnce(id);
      onEvent({ state: "done", result });
      return result;
    } catch (e) {
      const error = toPostdatedError("cheque", e);
      onEvent({ state: "failed", error });
      throw error;
    }
  }

  private async settleOnce(id: bigint): Promise<SettleResult> {
    const pool = this.pd.net.contracts.pool;
    const c = await this.pd.getCheque(id);
    const holder = c.holder === pool ? "pool" : c.holder === this.address("saver") ? "saver" : "receiver";
    const amount = BigInt(c.amount).toString();
    if (c.status === Status.Settled) return { hash: "", holder, amount };
    if (c.status !== Status.Open) throw new PostdatedError("This cheque was released, so there is nothing to settle.", "contract", "cheque", undefined, "NotOpen");

    if ((await this.pd.chainTime()) < Number(c.due)) {
      throw new PostdatedError("This cheque isn't due yet.", "contract", "cheque", undefined, "NotDue");
    }

    // Anyone may settle, so the payer sends it: the holder and the saver stay free to send something of their own.
    if (holder !== "pool") {
      const r = await this.pd.settle(this.keys.payer, id);
      return { hash: r.hash, holder, amount };
    }
    const h = await this.pd.held(id);
    const gain = h ? (h.face - h.cost).toString() : undefined;
    let hash = "";
    for (let i = 0; i < SETTLE_SWEEPS; i++) {
      const r = await this.pd.settleDue(this.keys.payer, 20);
      hash = r.hash || hash;
      for (let n = 0; n < SETTLE_READS; n++) {
        if (n) await new Promise((done) => setTimeout(done, SETTLE_READ_MS));
        if ((await this.pd.getCheque(id)).status === Status.Settled) return { hash, holder, amount, gain };
        // A full sweep may have stopped before this cheque: sweep again at once.
        if (r.value === 20) break;
      }
      if (r.value === 0) break;
    }
    throw new PostdatedError("The pool hasn't settled this cheque yet. Try again in a few seconds.", "network");
  }

  /**
   * Withdraw everything the saver holds in the pool. Skips the send if it holds no shares.
   * Reports the step as it starts and lands; throws after reporting a failure.
   */
  async withdrawAll(onEvent: (e: WithdrawEvent) => void): Promise<WithdrawResult> {
    onEvent({ state: "running" });
    try {
      const { saver } = this.keys;
      const shares = await this.pd.sharesOf(saver.publicKey());
      const result: WithdrawResult =
        shares > 0n
          ? await this.pd.withdraw(saver, shares).then((r) => ({ hash: r.hash, shares: shares.toString(), amount: r.value.toString() }))
          : { hash: "", shares: "0" };
      onEvent({ state: "done", result });
      return result;
    } catch (e) {
      const error = toPostdatedError("pool", e);
      onEvent({ state: "failed", error });
      throw error;
    }
  }
}
