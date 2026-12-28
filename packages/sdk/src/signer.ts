// Who signs: a keypair held here, or a wallet that keeps its key and asks its owner each time.
import type { Keypair } from "@stellar/stellar-sdk";
import type { Postdated } from "./client.ts";
import { PostdatedError } from "./errors.ts";

export interface WalletSigner {
  publicKey(): string;
  /** Throws a PostdatedError when the owner declines. */
  signTransaction(xdr: string, opts?: { networkPassphrase?: string; address?: string }): Promise<{ signedTxXdr: string; signerAddress?: string }>;
}
export type Signer = Keypair | WalletSigner;

/** What a wallet's account still needs before it can write and hold cheques here. */
export type WalletStep = "fund" | "trust" | "claim";

type Client = Pick<Postdated, "accountExists" | "canReceiveUsdc" | "hasClaimed" | "usdcBalance" | "friendbot" | "trustUsdc" | "claim">;

/** Read from the chain, in the order they must happen. An empty list means ready. */
export async function walletNeeds(pd: Client, address: string): Promise<WalletStep[]> {
  if (!(await pd.accountExists(address))) return ["fund", "trust", "claim"];
  if (!(await pd.canReceiveUsdc(address))) return (await pd.hasClaimed(address)) ? ["trust"] : ["trust", "claim"];
  // Someone who was already paid can use that; the grant is for a wallet with nothing to try with.
  const [balance, claimed] = await Promise.all([pd.usdcBalance(address), pd.hasClaimed(address)]);
  return balance > 0n || claimed ? [] : ["claim"];
}

/**
 * Test XLM from Friendbot, a USDC trustline, and the tap's one grant. Starts from what the chain says is
 * missing, so a retry never repeats a step that landed.
 */
export async function setUpWallet(pd: Client, who: Signer, onStep: (s: WalletStep) => void): Promise<void> {
  for (const step of await walletNeeds(pd, who.publicKey())) {
    onStep(step);
    if (step === "fund") await pd.friendbot(who.publicKey());
    else if (step === "trust") await pd.trustUsdc(who);
    else {
      try {
        await pd.claim(who);
      } catch (e) {
        if (!(e instanceof PostdatedError && e.errorName === "AlreadyClaimed")) throw e;
      }
    }
  }
}
