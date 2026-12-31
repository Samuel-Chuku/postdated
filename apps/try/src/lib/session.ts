// This tab's demo state. Keys are throwaway testnet keys and stay in sessionStorage:
// they survive a reload of this tab and disappear when it closes.
import type { BankProgress } from "@postdated/sdk/bank";
import type { CashProgress, DemoSecrets, SettleResult, SetupProgress, WithdrawResult } from "@postdated/sdk";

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

export type ReceiptKind = "fund" | "open" | "claim-payer" | "claim-saver" | "write" | "team" | "deposit" | "cash" | "settle" | "withdraw" | "ice" | "unpark" | "bank";

export interface SessionReceipt {
  kind: ReceiptKind;
  hash: string;
  at: number;
  /** write, cash and settle: the cheque number. write, team, deposit and cash: the amount in units. */
  id?: string;
  amount?: string;
  /** team: how many cheques the one transaction wrote. */
  count?: number;
}

/** One of the cheques the story wrote together. */
export interface TeamCheque {
  id: string;
  to: "receiver" | "saver";
  amount: string;
  days: number;
  memo: string;
}

export interface Session {
  secrets?: DemoSecrets;
  progress: SetupProgress;
  cheque?: WrittenCheque;
  /** Step 2 with several people: every cheque of that transaction. The story follows the first, `cheque`. */
  team?: TeamCheque[];
  refusal?: Refusal;
  receipts?: SessionReceipt[];
  /** Cash now's two steps, kept so a retry resumes instead of repeating. */
  cash?: CashProgress;
  /** The visitor moved on from Cash now to the due date. */
  atClock?: boolean;
  /** The settle, once it landed (or was found already settled). */
  settled?: SettleResult;
  /** Ada chose to wait for the date instead of Cash now (or the pool couldn't buy it). */
  waited?: boolean;
  /** The visitor moved on from the due date to the saver. */
  atSaver?: boolean;
  /** The saver's withdrawal, with what it put in and its slice of the pool at the time. */
  withdrawn?: Withdrawal;
  /** The pool page's record of what the saver has put in and not taken out (USDC units). */
  saverBook?: { deposited: string };
  /** Step 8: the Blend pool on ice, the guardian's pull-out and the pool's refusal to park again. */
  guardian?: GuardianStep;
  /** The visitor read the drill's result (or passed over it) and moved on to the bank. */
  atBank?: boolean;
  /** Step 9: Ada's withdrawal to a test bank, saved as it goes so a reload never pays twice. */
  bank?: BankProgress;
  /** The visitor finished without the bank step. */
  bankSkipped?: boolean;
}

export interface GuardianStep {
  /** When this tab asked for the ice status (Unix ms), and the demo admin's transaction if it sent one. */
  iceAt: number;
  iceTx?: string;
  /** The guardian's unpark after that, if there was cash parked. */
  unparkTx?: string;
  unparked?: string;
  /** The pool's answer to a park while on ice: VenueNotActive. */
  refusal?: Refusal;
}

export interface Withdrawal extends WithdrawResult {
  /** USDC units the saver put in at Cash now. */
  deposited?: string;
  /** The saver's share of the pool when it withdrew, in percent. */
  pct?: number;
}

/** v3: Cash now moved before the cancel attempt, so older sessions start over. */
const KEY = "postdated.try.v3";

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
