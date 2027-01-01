// Paying from a tab: the payer signs a new running total for each request, and the service checks it. No network, no fee.
// Only the last total matters, and only the tab contract can turn it into money.
import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { Signed, Tab } from "../../bindings/tab/src/index.ts";
import { formatUsdc } from "./amount.ts";
import type { Network } from "./network.ts";

export type { Tab };

/** One payment from a tab, as it travels from payer to service. */
export interface TabPayment {
  tab: bigint;
  /** Everything paid from this tab so far, this payment included. */
  total: bigint;
  signature: Buffer;
}

/** How long a service has to collect once its payer leaves, in real seconds. The test on testnet checks it against the contract. */
export const TAB_NOTICE_S = 120;

type Net = Pick<Network, "passphrase" | "contracts">;

/** The bytes the tab contract's `message(id, total)` returns: good for one total of one tab on one network. */
export function tabMessage(net: Net, tab: bigint, total: bigint): Buffer {
  const entry = (key: string, val: xdr.ScVal) => new xdr.ScMapEntry({ key: nativeToScVal(key, { type: "symbol" }), val });
  return Buffer.from(
    xdr.ScVal.scvMap([
      entry("contract", new Address(net.contracts.tab).toScVal()),
      entry("kind", nativeToScVal("tab_total", { type: "symbol" })),
      entry("network", xdr.ScVal.scvBytes(hash(Buffer.from(net.passphrase)))),
      entry("tab", nativeToScVal(tab, { type: "u64" })),
      entry("total", nativeToScVal(total, { type: "i128" })),
    ]).toXDR(),
  );
}

export const signTab = (net: Net, key: Keypair, tab: bigint, total: bigint): TabPayment => ({ tab, total, signature: Buffer.from(key.sign(tabMessage(net, tab, total))) });

/** One line, so it fits in a header or a chat: tab.12.300000.<signature>. */
export const tabPaymentText = (p: TabPayment): string => `tab.${p.tab}.${p.total}.${p.signature.toString("base64url")}`;

export function readTabPayment(text: string): TabPayment | undefined {
  const m = /^tab\.(\d{1,19})\.(\d{1,19})\.([A-Za-z0-9_-]{86})$/.exec(text.trim());
  return m ? { tab: BigInt(m[1]!), total: BigInt(m[2]!), signature: Buffer.from(m[3]!, "base64url") } : undefined;
}

export const toSigned = (p: TabPayment): Signed => ({ total: p.total, signature: p.signature });

/**
 * For the service, before it does the work: what this payment adds to `had`, the last total it accepted. Throws in plain
 * words when it isn't worth `price`. `tab` is the tab as the chain has it: check it again now and then, because a payer
 * who leaves gives you only the waiting period to collect.
 */
export function checkTabPayment(net: Net, tab: Tab, p: TabPayment, o: { me: string; had: bigint; price: bigint }): bigint {
  if (BigInt(tab.id) !== p.tab) throw new Error("This payment is for another tab.");
  if (tab.to !== o.me) throw new Error("This tab is for someone else, so it can't pay you.");
  if (tab.closed) throw new Error("This tab is closed.");
  if (BigInt(tab.leaves) !== 0n) throw new Error("The payer is closing this tab, so it takes no more payments. Collect what you have.");
  const before = o.had > BigInt(tab.taken) ? o.had : BigInt(tab.taken);
  if (p.total > BigInt(tab.amount)) throw new Error(`This tab holds ${formatUsdc(BigInt(tab.amount))} USDC, and this payment goes past that.`);
  const adds = p.total - before;
  if (adds < o.price || adds <= 0n) throw new Error(`This payment adds ${formatUsdc(adds > 0n ? adds : 0n)} USDC, and the price is ${formatUsdc(o.price)}. The total before it was ${formatUsdc(before)}.`);
  // Last, as it's the slow part.
  const key = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(Buffer.from(tab.key)));
  if (!key.verify(tabMessage(net, p.tab, p.total), p.signature)) throw new Error("The signature isn't the payer's.");
  return adds;
}

/** An account's own key, as the contract stores it. */
export const tabKey = (account: string): Buffer => Buffer.from(StrKey.decodeEd25519PublicKey(account));
