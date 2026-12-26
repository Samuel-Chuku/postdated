// The guardian loop: every 2 s, read the venue and the pool fresh, decide, and act at most once.
import { Postdated, withTimeout, type Keypair } from "@postdated/sdk";
import { decide, HIGH_UTIL, statusWord, type Action } from "./guardian-rules.ts";
import { Ring, say } from "./log.ts";

/** Shorter than a ledger (about 5 s), so an on-ice change is seen and answered in the next ledger. */
export const LOOP_MS = 2_000;
/** Each iteration's budget, from the design doc. */
export const LOOP_BUDGET_MS = 20_000;

export interface GuardianEntry {
  /** Unix ms. */
  at: number;
  kind: "park" | "unpark" | "status" | "failed";
  status: number;
  reason: string;
  amount?: string;
  tx?: string;
}

export interface GuardianView {
  status: number;
  cash: string;
  parked: string;
  value: string;
  lastLoopAt?: number;
  lastError?: string;
}

export class Guardian {
  readonly log = new Ring<GuardianEntry>(200);
  view?: GuardianView;
  private highUtilReads = 0;
  private lastStatus?: number;
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;

  constructor(
    private readonly pd: Postdated,
    private readonly key: Keypair,
    private readonly maxVenueBps: bigint,
  ) {}

  start() {
    const tick = async () => {
      await this.once();
      this.timer = setTimeout(tick, LOOP_MS);
    };
    void tick();
  }

  stop() {
    clearTimeout(this.timer);
  }

  /** One read-decide-act pass. Never overlaps itself. */
  async once(): Promise<Action | undefined> {
    if (this.running) return undefined;
    this.running = true;
    try {
      return await withTimeout(this.pass(), LOOP_BUDGET_MS, "guardian loop");
    } catch (e) {
      const message = e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e);
      if (this.view) this.view.lastError = message;
      say("guardian: loop failed:", message);
      return undefined;
    } finally {
      this.running = false;
    }
  }

  private async pass(): Promise<Action> {
    const [status, utilisation, state] = await Promise.all([this.pd.venueStatus(), this.pd.venueUtilisation(), this.pd.poolState()]);
    const reading = {
      status,
      utilisation,
      cash: BigInt(state.cash),
      parked: BigInt(state.venue_value),
      value: BigInt(state.value),
      maxVenueBps: this.maxVenueBps,
      highUtilReads: this.highUtilReads,
    };
    this.highUtilReads = utilisation > HIGH_UTIL ? this.highUtilReads + 1 : 0;
    this.view = { status, cash: String(reading.cash), parked: String(reading.parked), value: String(reading.value), lastLoopAt: Date.now() };
    if (this.lastStatus !== undefined && status !== this.lastStatus) {
      this.note({ at: Date.now(), kind: "status", status, reason: `venue status ${status} (${statusWord(status)})` });
    }
    this.lastStatus = status;

    const action = decide(reading);
    if (action.kind === "none") return action;
    try {
      const sent = action.kind === "park" ? await this.pd.park(this.key, action.amount) : await this.pd.unpark(this.key, action.amount);
      const moved = action.kind === "unpark" && typeof sent.value === "bigint" ? sent.value : action.amount;
      this.note({ at: Date.now(), kind: action.kind, status, reason: action.reason, amount: String(moved), tx: sent.hash });
    } catch (e) {
      const message = e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e);
      this.note({ at: Date.now(), kind: "failed", status, reason: `${action.kind} ${action.amount}: ${message}` });
    }
    // A park that races the venue going on ice is refused by the pool itself (VenueNotActive), so nothing is lost.
    return action;
  }

  private note(entry: GuardianEntry) {
    this.log.push(entry);
    say("guardian:", entry.kind, entry.reason, entry.amount ?? "", entry.tx ?? "");
  }
}
