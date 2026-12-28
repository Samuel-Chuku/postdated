// The visitor's own wallet (Varial, formerly Freighter), shared by every app page. The key never leaves the
// wallet: it signs what its owner approves, and testnet only. The wallet's library loads when it's first needed.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { PostdatedError, setUpWallet, walletNeeds, type WalletSigner, type WalletStep } from "@postdated/sdk";
import { net, pd } from "./net.ts";

export type WalletState =
  | { at: "off" }
  | { at: "connecting" }
  | { at: "missing" }
  | { at: "declined" }
  | { at: "on"; address: string; testnet: boolean };

/** Remembers only that this browser connected a wallet, so a page load can pick it up again. */
const KEY = "postdated.wallet";
let state: WalletState = { at: "off" };
/** Goes up when the wallet's account changed on chain, so pages read it again. */
let rev = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function set(next: WalletState) {
  const same = next.at === "on" && state.at === "on" && next.address === state.address && next.testnet === state.testnet;
  if (same) return;
  state = next;
  emit();
}
export function walletMoved() {
  rev++;
  emit();
}

function remember(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: connect again after a reload */
  }
}
function remembered() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

async function library() {
  const m = await import("@stellar/varial-sdk");
  // A CommonJS bundle: its functions sit on `default` in some builds.
  return "requestAccess" in m ? m : (m as { default: typeof import("@stellar/varial-sdk") }).default;
}

async function onTestnet(): Promise<boolean> {
  const d = await (await library()).getNetworkDetails();
  return !d.error && d.networkPassphrase === net.passphrase;
}

export async function connectWallet() {
  set({ at: "connecting" });
  try {
    const w = await library();
    // Answers within 2 s even with no wallet installed; the other calls would wait for ever.
    if (!(await w.isConnected()).isConnected) return set({ at: "missing" });
    const { address, error } = await w.requestAccess();
    if (error || !address) return set({ at: "declined" });
    set({ at: "on", address, testnet: await onTestnet() });
    remember(true);
  } catch {
    set({ at: "declined" });
  }
}

export function disconnectWallet() {
  remember(false);
  set({ at: "off" });
}

/** Reads the wallet again without asking its owner anything: on load, and when they come back from the wallet. */
async function refresh() {
  if (!remembered() || state.at === "connecting") return;
  try {
    const w = await library();
    if (!(await w.isConnected()).isConnected || !(await w.isAllowed()).isAllowed) return;
    const { address } = await w.getAddress();
    const testnet = !!address && (await onTestnet());
    // Still wanted: Disconnect may have been pressed meanwhile. A locked wallet gives no address.
    if (remembered()) set(address ? { at: "on", address, testnet } : { at: "off" });
  } catch {
    /* keep what we have */
  }
}
if (typeof window !== "undefined") {
  void refresh();
  window.addEventListener("focus", () => void refresh());
}

const refused = (name: string, message: string) => new PostdatedError(message, "wallet", undefined, undefined, name);

function signerFor(address: string): WalletSigner {
  return {
    publicKey: () => address,
    signTransaction: async (xdr) => {
      if (!(await onTestnet())) throw refused("WalletNetwork", "Your wallet isn't on Testnet. Nothing was sent.");
      const r = await (await library()).signTransaction(xdr, { networkPassphrase: net.passphrase, address });
      if (r.error || !r.signedTxXdr) throw refused("WalletDeclined", "It wasn't approved in your wallet. Nothing was sent.");
      if (r.signerAddress && r.signerAddress !== address) throw refused("WalletAccount", "Your wallet signed with a different account. Nothing was sent.");
      return r;
    },
  };
}

export interface Connected {
  address: string;
  signer: WalletSigner;
}

/** `wallet` is set only while a wallet is connected and on testnet: the account the pages act as. */
export function useWallet(): { state: WalletState; wallet?: Connected; rev: number } {
  const s = useSyncExternalStore(subscribe, () => state);
  const n = useSyncExternalStore(subscribe, () => rev);
  const address = s.at === "on" && s.testnet ? s.address : undefined;
  const wallet = useMemo(() => (address ? { address, signer: signerFor(address) } : undefined), [address]);
  return { state: s, wallet, rev: n };
}

/** What the wallet's account still needs, and the button that does it. */
export function useWalletSetup(wallet: Connected | undefined) {
  const address = wallet?.address;
  const [needs, setNeeds] = useState<{ address: string; steps: WalletStep[] } | undefined>();
  const [step, setStep] = useState<WalletStep | undefined>();
  const [error, setError] = useState<PostdatedError | undefined>();
  const read = useCallback(async (a: string) => setNeeds({ address: a, steps: await walletNeeds(pd, a) }), []);
  useEffect(() => {
    setError(undefined);
    if (address) read(address).catch(() => undefined);
  }, [address, read]);
  const run = useCallback(async () => {
    if (!wallet) return;
    setError(undefined);
    try {
      await setUpWallet(pd, wallet.signer, setStep);
    } catch (e) {
      setError(e instanceof PostdatedError ? e : new PostdatedError(e instanceof Error ? e.message : "failed", "network"));
    }
    setStep(undefined);
    await read(wallet.address).catch(() => undefined);
    walletMoved();
  }, [wallet, read]);
  return { needs: needs && needs.address === address ? needs.steps : undefined, step, error, run };
}

// ---- what a wallet put into the pool from this browser -------------------------------------------------
const bookKey = (address: string) => `postdated.saver.${address}`;
/** USDC units put in and not taken out, or undefined when this browser hasn't seen the deposits. */
export function walletDeposited(address: string): bigint | undefined {
  try {
    const v = localStorage.getItem(bookKey(address));
    return v ? BigInt(v) : undefined;
  } catch {
    return undefined;
  }
}
export function bookWalletDeposit(address: string, units: bigint) {
  try {
    localStorage.setItem(bookKey(address), units.toString());
  } catch {
    /* the position still shows, without the gain */
  }
}
