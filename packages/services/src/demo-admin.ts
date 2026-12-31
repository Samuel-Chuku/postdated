// The demo admin: lets the try page put the testnet venue on ice and back. It holds the venue admin key.
// Limits from the design doc: 1 change per 30 s per IP, 60 per day in total. An "ice" change is undone
// automatically after RESTORE_MS, so one visitor can't leave the venue on ice for the next.
import { Postdated, withTimeout, type Keypair } from "@postdated/sdk";
import { errorLine, say } from "./log.ts";

export const PER_IP_MS = 30_000;
export const PER_DAY = 60;
export const RESTORE_MS = 180_000;
/** One change's budget. A call that never answers must not keep the control busy for everyone after it. */
export const SET_BUDGET_MS = 40_000;
/** A failed return to active is tried again this often. */
export const RETRY_MS = 15_000;
export const ICE_STATUS = 2;
export const ACTIVE_STATUS = 0;

export type Wanted = "ice" | "active";

/** Fixed-window limits; pure so it can be tested without a clock. */
export class RateLimit {
  private lastByIp = new Map<string, number>();
  private day = "";
  private used = 0;

  /** Milliseconds to wait, or 0 if allowed (and then counted). */
  take(ip: string, now: number): number {
    const day = new Date(now).toISOString().slice(0, 10);
    if (day !== this.day) {
      this.day = day;
      this.used = 0;
    }
    const last = this.lastByIp.get(ip);
    if (last !== undefined && now - last < PER_IP_MS) return PER_IP_MS - (now - last);
    if (this.used >= PER_DAY) return Date.parse(`${day}T00:00:00Z`) + 86_400_000 - now;
    this.lastByIp.set(ip, now);
    this.used++;
    if (this.lastByIp.size > 10_000) this.lastByIp.clear();
    return 0;
  }
}

export interface Change {
  status: number;
  tx?: string;
  unchanged?: boolean;
  /** Unix ms when an "ice" status will be undone. */
  restoreAt?: number;
}

export class DemoAdmin {
  readonly limit = new RateLimit();
  restoreAt?: number;
  private restoreTimer?: ReturnType<typeof setTimeout>;
  private busy = false;
  private turn = 0;

  constructor(
    private readonly pd: Postdated,
    private readonly key: Keypair,
  ) {}

  async set(wanted: Wanted): Promise<Change> {
    if (this.busy) throw new Error("A status change is already being sent. Try again in a few seconds.");
    this.busy = true;
    try {
      return await withTimeout(this.change(wanted, ++this.turn), SET_BUDGET_MS, "demo admin change");
    } catch (e) {
      // The ice change may still land after we stopped waiting, so its undoing is planned all the same.
      if (wanted === "ice") this.schedule("ice");
      say("demo admin: change failed:", wanted, errorLine(e));
      throw e;
    } finally {
      this.busy = false;
    }
  }

  private async change(wanted: Wanted, turn: number): Promise<Change> {
    const status = wanted === "ice" ? ICE_STATUS : ACTIVE_STATUS;
    const now = await this.pd.venueStatus();
    // Idempotent: asking for the status the venue already has sends nothing.
    const already = wanted === "ice" ? now > 1 : now <= 1;
    let tx: string | undefined;
    if (!already) tx = (await this.pd.setVenueStatus(this.key, status)).hash;
    // One that answers after its budget, with another change made since, has no say in the timer any more.
    if (turn === this.turn) this.schedule(wanted);
    say("demo admin: venue", wanted, already ? "(already)" : tx);
    return { status: already ? now : status, tx, unchanged: already, restoreAt: this.restoreAt };
  }

  private schedule(wanted: Wanted) {
    clearTimeout(this.restoreTimer);
    this.restoreAt = undefined;
    if (wanted !== "ice") return;
    this.restoreAt = Date.now() + RESTORE_MS;
    const restore = () => {
      this.set("active").catch((e) => {
        say("demo admin: restore failed:", errorLine(e));
        this.restoreTimer = setTimeout(restore, RETRY_MS);
      });
    };
    this.restoreTimer = setTimeout(restore, RESTORE_MS);
  }
}
