// Contract errors, decoded from simulation and transaction failures into the
// names in spec/postdated.md, with a plain-language reason for people.

import { ChequeError } from "../../bindings/cheque/src/index.ts";
import { PoolError } from "../../bindings/pool/src/index.ts";
import { BatchError } from "../../bindings/batch/src/index.ts";
import { AllowanceError } from "../../bindings/allowance/src/index.ts";
import { TabError } from "../../bindings/tab/src/index.ts";
import { TapError } from "../../bindings/tap/src/index.ts";
import { MockVenueError } from "../../bindings/venue/src/index.ts";

export type ContractName = "cheque" | "pool" | "tap" | "batch" | "tab" | "allowance" | "venue";

// Generated from the contracts' wasm, so the names can't drift from the spec.
const fromBinding = (table: Record<number, { message: string }>) =>
  Object.fromEntries(Object.entries(table).map(([code, e]) => [Number(code), e.message])) as Record<number, string>;

const NAMES: Record<ContractName, Record<number, string>> = {
  cheque: fromBinding(ChequeError),
  pool: fromBinding(PoolError),
  tap: fromBinding(TapError),
  batch: fromBinding(BatchError),
  tab: fromBinding(TabError),
  allowance: fromBinding(AllowanceError),
  venue: fromBinding(MockVenueError),
};

const REASONS: Record<string, string> = {
  "cheque.InvalidAmount": "A cheque must be for more than zero.",
  "cheque.DueTooSoon": "The due date is too close. A cheque must be due at least one day out.",
  "cheque.DueTooFar": "The due date is too far out for this contract.",
  "cheque.NotFound": "There is no cheque with that number.",
  "cheque.NotHolder": "Only the cheque's holder can release it. The payer can't cancel, so the money stays locked for the holder.",
  "cheque.NotOpen": "This cheque is already settled or released.",
  "cheque.NotDue": "This cheque isn't due yet.",
  "cheque.PastDue": "This cheque is past due, so it can only be settled now.",
  "cheque.InvalidRecipient": "A cheque can't be made out to the cheque contract itself.",
  "tap.AlreadyClaimed": "This account already took its test USDC from the tap.",
  "tap.Empty": "The tap's test USDC has run out. It's restocked by hand; try again later.",
  "tap.DailyCapReached": "The tap has given out today's test USDC. It resets at midnight UTC.",
  "batch.NoPayments": "The list is empty.",
  "batch.TooManyPayments": "One payment list can hold at most 20 cheques.",
  "batch.InvalidAmount": "Every cheque must be for more than zero.",
  "batch.PaymentTooLarge": "One cheque in a list can be for at most 10,000 USDC.",
  "batch.TotalTooLarge": "One list can lock at most 50,000 USDC.",
  "batch.TotalMismatch": "The amounts don't add up to the total that was agreed.",
  "batch.MemoTooLong": "A memo in the list is too long.",
  "batch.InvalidRecipient": "A cheque can't be made out to one of Postdated's own contracts.",
  "batch.DueTooSoon": "A due date is too close. A cheque must be due at least one day out.",
  "batch.DueTooFar": "A due date is too far out for the cheque contract.",
  "batch.WriteFailed": "A cheque in the list was refused, most often because the payer has too little USDC. None were written.",
  "tab.NotFound": "There's no tab with that number.",
  "tab.InvalidAmount": "A tab must be for more than zero.",
  "tab.InvalidRecipient": "A tab can't be for its own payer or for the tab contract.",
  "tab.InvalidTotal": "That total is less than what was collected already, or more than the tab holds.",
  "tab.Closed": "This tab is closed.",
  "allowance.NotFound": "There's no such allowance or tab, or nothing to send back.",
  "allowance.InvalidAmount": "The amount must be more than zero.",
  "allowance.InvalidLimit": "The limits must be more than zero, at most 10,000 USDC a cheque and 50,000 a day, and a day must allow at least one full cheque.",
  "allowance.InvalidExpiry": "The end date must be in the future, at most 90 days away.",
  "allowance.InvalidAgent": "The agent needs its own key, not the owner's.",
  "allowance.BalanceTooLarge": "One allowance can hold at most 50,000 USDC.",
  "allowance.Closed": "The owner has closed this allowance.",
  "allowance.Expired": "This allowance has passed its end date.",
  "allowance.OverChequeLimit": "That's more than the owner allows for one cheque.",
  "allowance.OverDayLimit": "That would go over what the owner allows in 24 hours.",
  "allowance.TooManyCheques": "An agent can write at most 20 cheques and tabs in 24 hours.",
  "allowance.NotEnoughLeft": "There isn't enough left in this allowance.",
  "allowance.MemoTooLong": "The memo is too long.",
  "allowance.InvalidRecipient": "A cheque can't be made out to one of Postdated's own contracts.",
  "allowance.DueTooSoon": "The due date is too close. A cheque must be due at least one day out.",
  "allowance.DueTooFar": "The due date is too far out for the cheque contract.",
  "allowance.WriteFailed": "The cheque contract refused the cheque. Nothing was written.",
  "allowance.NotReturned": "The holder hasn't returned this cheque.",
  "allowance.NeedsApproval": "The agent can't write this one alone. Its owner has to approve it.",
  "allowance.NoPayments": "The list is empty.",
  "allowance.NoRequest": "This request isn't waiting any more. It was answered, or the agent sent a newer one.",
  "allowance.RequestExpired": "This request is more than 7 days old. The agent has to send it again.",
  "allowance.TotalMismatch": "The total doesn't match what the agent asked for.",
  "allowance.TooManyTabs": "An agent can have at most 5 tabs open at once.",
  "allowance.TabFailed": "The tab contract refused. Nothing moved.",
  "pool.TooCloseToDue": "The cheque is too close to its due date to cash early.",
  "pool.ChequeTooLarge": "The cheque is larger than the pool buys.",
  "pool.BelowMinOut": "The price moved below what you accepted. Get a fresh quote.",
  "pool.NotHolder": "Only the cheque's holder can cash it.",
  "pool.ChequeNotOpen": "This cheque is already settled or released.",
  "pool.InsufficientLiquidity": "The pool doesn't have enough cash for this right now.",
  "pool.VenueNotActive": "The Blend pool isn't active, so the pool refuses to put money into it.",
  "pool.Paused": "The pool is paused. Withdrawals still work.",
  "pool.NotGuardian": "Only the guardian can put the pool's cash into Blend.",
  "pool.VenueCapExceeded": "That would put more than the pool's limit into Blend.",
  "pool.VenueHealthy": "The Blend pool is active, so only the guardian can pull cash out of it.",
};

export class PostdatedError extends Error {
  constructor(
    message: string,
    readonly kind: "contract" | "network" | "funding" | "wallet",
    readonly contract?: ContractName,
    readonly code?: number,
    readonly errorName?: string,
  ) {
    super(message);
    this.name = "PostdatedError";
  }
  /** "NotHolder (cheque error 5)" for contract errors. */
  get label(): string | undefined {
    return this.errorName ? `${this.errorName} (${this.contract} error ${this.code})` : undefined;
  }
}

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;

/** Decode a contract error from any thrown value or message. Undefined if it isn't one. */
export function contractError(contract: ContractName, from: unknown): PostdatedError | undefined {
  const text = typeof from === "string" ? from : from instanceof Error ? from.message : String(from);
  const m = CONTRACT_ERROR.exec(text);
  if (!m) return undefined;
  const code = Number(m[1]);
  const name = NAMES[contract][code] ?? `Error${code}`;
  return new PostdatedError(REASONS[`${contract}.${name}`] ?? `The ${contract} contract refused: ${name}.`, "contract", contract, code, name);
}

/** Any failure as a PostdatedError with a short, secret-free message. */
export function toPostdatedError(contract: ContractName | undefined, from: unknown): PostdatedError {
  if (from instanceof PostdatedError) return from;
  if (contract) {
    const decoded = contractError(contract, from);
    if (decoded) return decoded;
  }
  const raw = from instanceof Error ? from.message : String(from);
  // Library errors can carry URLs and whole envelopes; keep the first line, without URLs.
  const line = raw.split("\n")[0].replace(/https?:\/\/\S+/g, "<url>").slice(0, 200);
  return new PostdatedError(line || "Network request failed", "network", contract);
}

/** A contract error by name, as returned in a binding's Err result. */
export function errorFromName(contract: ContractName, name: string): PostdatedError {
  const code = Number(Object.entries(NAMES[contract]).find(([, n]) => n === name)?.[0] ?? 0);
  return contractError(contract, `Error(Contract, #${code})`) ?? new PostdatedError(name, "contract", contract, code, name);
}

export const errorNames = NAMES;
