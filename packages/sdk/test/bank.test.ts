import { describe, expect, it } from "vitest";
import { Account, Keypair, type Transaction } from "@stellar/stellar-sdk";
import { usdc } from "../src/amount.ts";
import { BankWithdrawal, checkPayment, type Anchor, type AnchorTx, type BankProgress } from "../src/bank.ts";
import type { Postdated } from "../src/client.ts";
import { PostdatedError } from "../src/errors.ts";

const USDC = { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" };
const ASK: AnchorTx = {
  status: "pending_user_transfer_start",
  amount_in: "10",
  amount_in_asset: `stellar:USDC:${USDC.issuer}`,
  withdraw_anchor_account: Keypair.random().publicKey(),
  withdraw_memo: "42",
  withdraw_memo_type: "id",
};
const DONE: AnchorTx = { ...ASK, status: "completed", amount_out: "9" };

/** A chain that records payments. `known` maps a hash to its status; the clock moves 10 s per read. */
function fake(known: Record<string, string> = {}, submit?: () => void) {
  const sent: Transaction[] = [];
  let now = 1_000;
  const pd = {
    net: { passphrase: "Test SDF Network ; September 2015", usdc: USDC },
    usdcBalance: async () => usdc(2_000),
    chainTime: async () => (now += 10),
    server: {
      getAccount: async (a: string) => new Account(a, "1"),
      getTransaction: async (h: string) => ({ status: known[h] ?? "NOT_FOUND" }),
    },
    submitClassic: async (tx: Transaction) => {
      sent.push(tx);
      submit?.();
      return tx.hash().toString("hex");
    },
  } as unknown as Postdated;
  return { pd, sent };
}
const anchorOf = (...answers: AnchorTx[]): Anchor => ({
  start: async () => ({ id: "a1", url: "https://anchor.test/form" }),
  tx: async () => (answers.length > 1 ? answers.shift()! : answers[0]!),
});
const nap = async () => undefined;

describe("checkPayment", () => {
  const refuses = (change: Partial<AnchorTx>, balance = usdc(2_000)) => expect(() => checkPayment({ ...ASK, ...change }, USDC, balance)).toThrow(/nothing was sent/);
  it("accepts exactly the limit", () => expect(checkPayment(ASK, USDC, usdc(10)).amount).toBe(usdc(10)));
  it("refuses one unit over the limit, zero, or no amount", () => {
    refuses({ amount_in: "10.0000001" });
    refuses({ amount_in: "0" });
    refuses({ amount_in: undefined });
  });
  it("refuses more than the account holds", () => refuses({}, usdc(10) - 1n));
  it("refuses another asset, a bad account and a missing memo", () => {
    refuses({ amount_in_asset: "stellar:USDC:GDIFFERENT" });
    refuses({ withdraw_anchor_account: "nobody" });
    refuses({ withdraw_memo: undefined });
  });
});

describe("BankWithdrawal", () => {
  it("pays once however often the anchor asks, and saves the hash before sending", async () => {
    const saved: BankProgress[] = [];
    let savedAtSend: BankProgress | undefined;
    const { pd, sent } = fake({}, () => (savedAtSend = saved.at(-1)));
    const w = new BankWithdrawal(pd, Keypair.random(), anchorOf(ASK, ASK, ASK, DONE), {}, (p) => saved.push(p), nap);
    expect(await w.open()).toBe("https://anchor.test/form");
    const end = await w.finish();
    expect(sent).toHaveLength(1);
    expect(savedAtSend?.pay?.hash).toBe(sent[0]!.hash().toString("hex"));
    expect(end).toMatchObject({ paid: true, completed: true, out: "9" });
  });
  it("doesn't pay again when an earlier payment landed", async () => {
    const { pd, sent } = fake({ abc: "SUCCESS" });
    const before = { id: "a1", url: "https://anchor.test/form", pay: { hash: "abc", until: 9_999, amount: "1" } };
    await new BankWithdrawal(pd, Keypair.random(), anchorOf(ASK, DONE), before, () => undefined, nap).finish();
    expect(sent).toHaveLength(0);
  });
  it("waits until an unseen payment can no longer land before paying again", async () => {
    const { pd, sent } = fake();
    let naps = 0;
    const before = { id: "a1", url: "https://anchor.test/form", pay: { hash: "lost", until: 1_050, amount: "1" } };
    const w = new BankWithdrawal(pd, Keypair.random(), anchorOf(ASK, DONE), before, () => undefined, async () => {
      if (sent.length === 0) naps++;
    });
    await w.finish();
    expect(sent).toHaveLength(1);
    expect(naps).toBeGreaterThanOrEqual(5);
  });
  it("stops with the anchor's reason, and refuses a form that isn't https", async () => {
    const { pd, sent } = fake();
    const w = new BankWithdrawal(pd, Keypair.random(), anchorOf({ status: "expired" }), { id: "a1", url: "x" }, () => undefined, nap);
    await expect(w.finish()).rejects.toThrow(/expired/);
    expect(sent).toHaveLength(0);
    const bad: Anchor = { ...anchorOf(ASK), start: async () => ({ id: "a1", url: "http://anchor.test" }) };
    await expect(new BankWithdrawal(pd, Keypair.random(), bad, {}, () => undefined, nap).open()).rejects.toBeInstanceOf(PostdatedError);
  });
  it("sends nothing once stopped", async () => {
    const { pd, sent } = fake();
    const w = new BankWithdrawal(pd, Keypair.random(), anchorOf(ASK), { id: "a1", url: "x" }, () => undefined, nap);
    w.stop();
    await w.finish();
    expect(sent).toHaveLength(0);
  });
});
