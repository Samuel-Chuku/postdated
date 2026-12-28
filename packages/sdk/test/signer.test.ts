import { describe, expect, it, vi } from "vitest";
import { Account, Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import dep from "../../../deployments/testnet.json" with { type: "json" };
import { Postdated } from "../src/client.ts";
import { PostdatedError } from "../src/errors.ts";
import { networkFrom } from "../src/network.ts";
import { setUpWallet, walletNeeds, type WalletSigner } from "../src/signer.ts";

const key = Keypair.random();
/** A chain with one account; the steps change it the way testnet would. */
function chain(state = { exists: false, trusts: false, claimed: false }) {
  return {
    state,
    accountExists: vi.fn(async () => state.exists),
    canReceiveUsdc: vi.fn(async () => state.trusts),
    hasClaimed: vi.fn(async () => state.claimed),
    usdcBalance: vi.fn(async (): Promise<bigint> => (state.claimed ? 1n : 0n)),
    friendbot: vi.fn(async () => ((state.exists = true), "")),
    trustUsdc: vi.fn(async () => ((state.trusts = true), "")),
    claim: vi.fn(async () => ((state.claimed = true), { hash: "", value: 0n })),
  };
}

describe("setting up a wallet's account", () => {
  it("does what is missing, in order, and leaves nothing to do", async () => {
    const pd = chain();
    const steps: string[] = [];
    await setUpWallet(pd, key, (s) => steps.push(s));
    expect(steps).toEqual(["fund", "trust", "claim"]);
    expect(await walletNeeds(pd, key.publicKey())).toEqual([]);
  });

  it("starts again after a declined step without repeating the ones that landed", async () => {
    const pd = chain();
    pd.claim.mockRejectedValueOnce(new PostdatedError("no", "wallet", undefined, undefined, "WalletDeclined"));
    await expect(setUpWallet(pd, key, () => {})).rejects.toThrow("no");
    await setUpWallet(pd, key, () => {});
    expect(pd.friendbot).toHaveBeenCalledTimes(1);
    expect(pd.trustUsdc).toHaveBeenCalledTimes(1);
    expect(pd.claim).toHaveBeenCalledTimes(2);
  });

  it("asks nothing of a wallet that already holds USDC", async () => {
    const pd = chain({ exists: true, trusts: true, claimed: false });
    pd.usdcBalance.mockResolvedValue(5n);
    expect(await walletNeeds(pd, key.publicKey())).toEqual([]);
  });

  it("treats a grant already taken as done", async () => {
    const pd = chain({ exists: true, trusts: true, claimed: false });
    pd.claim.mockRejectedValueOnce(new PostdatedError("taken", "contract", "tap", 1, "AlreadyClaimed"));
    await expect(setUpWallet(pd, key, () => {})).resolves.toBeUndefined();
  });
});

describe("a wallet signing", () => {
  const pd = new Postdated(networkFrom(dep as never));
  vi.spyOn(pd.server, "getAccount").mockImplementation(async () => new Account(key.publicKey(), "1") as never);

  it("asks the wallet for its own account on testnet, and sends what the wallet signed", async () => {
    const sent = vi.spyOn(pd, "submitClassic").mockResolvedValue("hash");
    const wallet: WalletSigner = {
      publicKey: () => key.publicKey(),
      signTransaction: vi.fn(async (xdr: string) => {
        const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
        tx.sign(key);
        return { signedTxXdr: tx.toXDR() };
      }),
    };
    expect(await pd.trustUsdc(wallet)).toBe("hash");
    expect(wallet.signTransaction).toHaveBeenCalledWith(expect.any(String), { networkPassphrase: Networks.TESTNET, address: key.publicKey() });
    expect(sent.mock.calls[0]![0].signatures).toHaveLength(1);
  });

  it("sends nothing when the owner declines", async () => {
    const sent = vi.spyOn(pd, "submitClassic").mockClear();
    const declined = new PostdatedError("declined", "wallet", undefined, undefined, "WalletDeclined");
    await expect(pd.trustUsdc({ publicKey: () => key.publicKey(), signTransaction: async () => Promise.reject(declined) })).rejects.toBe(declined);
    expect(sent).not.toHaveBeenCalled();
  });
});
