// pnpm --filter @postdated/e2e test:slow-wallet: someone takes their time to approve in their wallet, and other people
// write cheques meanwhile. A cheque's number is only known when it lands, so the wallet's transaction must still go
// through, for one cheque and for a full list. Fresh accounts, no secret. Takes 5,000 test USDC from the tap.
import { readFileSync } from "node:fs";
import { BATCH_LIMITS, Keypair, Postdated, networkFrom, setUpWallet, usdc, type WalletSigner } from "@postdated/sdk";

const pd = new Postdated(networkFrom(JSON.parse(readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"))));
const [owner, other] = [Keypair.random(), Keypair.random()];
await Promise.all([owner, other].map((k) => setUpWallet(pd, k, () => undefined)));

/** Signs like a wallet, after `n` cheques by someone else have landed. */
const slow = (n: number): WalletSigner => ({
  publicKey: () => owner.publicKey(),
  signTransaction: async (xdr, o) => {
    for (let i = 0; i < n; i++) await pd.write(other, { to: owner.publicKey(), amount: usdc(1), due: await pd.dueIn(30), memo: "meanwhile" });
    const { basicNodeSigner } = await import("@stellar/stellar-sdk/contract");
    return basicNodeSigner(owner, pd.net.passphrase).signTransaction(xdr, o) as Promise<{ signedTxXdr: string }>;
  },
});
const to = other.publicKey();

const one = await pd.write(slow(3), { to, amount: usdc(5), due: await pd.dueIn(60), memo: "one" });
console.log(`ok    cheque ${one.value} was written though 3 others landed first: ${one.hash}`);

const start = await pd.dueIn(0);
const list = Array.from({ length: BATCH_LIMITS.payments }, (_, i) => ({ to, amount: usdc(1 + i), due: start + BigInt((30 + i) * pd.net.daySeconds), memo: `line ${i + 1}` }));
const many = await pd.writeAll(slow(3), list);
const saved = await pd.getCheques(many.value);
if (saved.length !== list.length || saved.some((c, i) => BigInt(c.amount) !== list[i]!.amount || c.payer !== owner.publicKey())) throw new Error("the list isn't what was signed");
console.log(`ok    a list of ${list.length} was written though 3 others landed first: ${many.hash}`);
