// This tab's demo state. Keys are throwaway testnet keys and stay in sessionStorage:
// they survive a reload of this tab and disappear when it closes.
import type { DemoSecrets, SetupProgress } from "@postdated/sdk";

export interface WrittenCheque {
  id: string;
  amount: string;
  /** Unix seconds (ledger time). */
  due: number;
  /** Protocol days it was written for. */
  days: number;
  memo: string;
  hash: string;
  writtenAt: number;
}

export interface Refusal {
  label: string;
  /** The contract error's name, e.g. NotHolder; the page words it in the visitor's language. */
  name?: string;
  message: string;
  at: number;
}

export type ReceiptKind = "fund" | "open" | "claim-payer" | "claim-saver" | "write";

export interface SessionReceipt {
  kind: ReceiptKind;
  hash: string;
  at: number;
  /** For "write": the cheque number and amount in units. */
  id?: string;
  amount?: string;
}

export interface Session {
  secrets?: DemoSecrets;
  progress: SetupProgress;
  cheque?: WrittenCheque;
  refusal?: Refusal;
  receipts?: SessionReceipt[];
}

const KEY = "postdated.try.v2";

export function loadSession(): Session {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (raw) return { progress: {}, ...JSON.parse(raw) };
  } catch {
    /* private mode or corrupt: start fresh */
  }
  return { progress: {} };
}

export function saveSession(s: Session) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: the demo still runs, it just won't survive a reload */
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
