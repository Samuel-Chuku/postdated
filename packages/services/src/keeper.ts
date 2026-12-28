// The keeper: settles every cheque a minute after its due date, so its holder is paid without pressing anything.
// Settling pays only the cheque's current holder, whoever sends it; the keeper spends nothing but fees. If it's
// down, cheques stay locked and anyone can still settle them.
import { Postdated, PostdatedError, Status, withTimeout, type Keypair } from "@postdated/sdk";
import { afterFailure, MAX_SENDS, readyToSettle, track, type Tracked } from "./keeper-rules.ts";
import { Ring, say } from "./log.ts";

const LOOP_MS = 10_000;
/** Each pass's budget: reading events, then a few settles. */
const LOOP_BUDGET_MS = 120_000;
/** Failed passes in a row before the event cursor is dropped and read again from a day back. */
const RESET_AFTER = 3;

export interface KeeperEntry {
  at: number;
  kind: "setup" | "settle" | "failed";
  text: string;
  tx?: string;
}

export class Keeper {
  readonly log = new Ring<KeeperEntry>(100);
  lastRunAt?: number;
  lastError?: string;
  private readonly open = new Map<bigint, Tracked>();
  private cursor?: string;
  private failures = 0;
  private ready = false;
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly pd: Postdated,
    private readonly key: Keypair,
  ) {}

  get account() {
    return this.key.publicKey();
  }

  /** Open cheques it is following. */
  get waiting() {
    return this.open.size;
  }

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

  /** One pass. Never overlaps itself. */
  async once() {
    if (this.running) return;
    this.running = true;
    try {
      await withTimeout(this.pass(), LOOP_BUDGET_MS, "keeper pass");
      this.lastRunAt = Date.now();
      this.lastError = undefined;
      this.failures = 0;
    } catch (e) {
      this.lastError = short(e);
      say("keeper: pass failed:", this.lastError);
      if (++this.failures >= RESET_AFTER) {
        this.cursor = undefined;
        this.failures = 0;
      }
    } finally {
      this.running = false;
    }
  }

  private async pass() {
    if (!this.ready) {
      if (!(await this.pd.accountExists(this.account))) this.note("setup", "opened the keeper's account", await this.pd.friendbot(this.account));
      this.ready = true;
    }
    const seen = await this.pd.chequeEvents(this.cursor);
    for (const c of seen.written) if (!this.open.has(c.id)) this.open.set(c.id, track(c.id, c.due));
    for (const id of seen.closed) this.open.delete(id);
    this.cursor = seen.cursor;
    // Still catching up: a cheque that looks open may be closed on a later page.
    if (!seen.caughtUp) return;

    const now = await this.pd.chainTime();
    let sends = 0;
    let sweepPool: Tracked | undefined;
    for (const c of readyToSettle(this.open.values(), now)) {
      if (sends >= MAX_SENDS) break;
      const cheque = await this.pd.getCheque(c.id);
      if (cheque.status !== Status.Open) {
        this.open.delete(c.id);
      } else if (cheque.holder === this.pd.net.contracts.pool) {
        sweepPool ??= c;
      } else {
        sends++;
        await this.attempt(c, now, async () => this.note("settle", `settled cheque ${c.id}`, (await this.pd.settle(this.key, c.id)).hash));
      }
    }
    // The pool settles its own, oldest first, so its books move with the money. Its closed cheques drop out by event.
    if (sweepPool) {
      await this.attempt(sweepPool, now, async () => {
        const r = await this.pd.settleDue(this.key, MAX_SENDS);
        if (r.value > 0) this.note("settle", `the pool settled ${r.value} due cheque(s)`, r.hash);
      });
    }
  }

  private async attempt(c: Tracked, now: number, send: () => Promise<void>) {
    try {
      await send();
    } catch (e) {
      // Someone else settled it first: the next read of events drops it.
      if (e instanceof PostdatedError && e.errorName === "NotOpen") return;
      const next = afterFailure(c, now);
      if (next) this.open.set(c.id, next);
      else this.open.delete(c.id);
      this.note("failed", `cheque ${c.id}: ${short(e)}${next ? "" : " (left for a person to settle)"}`);
    }
  }

  private note(kind: KeeperEntry["kind"], text: string, tx?: string) {
    this.log.push({ at: Date.now(), kind, text, tx });
    say("keeper:", kind, text, tx ?? "");
  }
}

/** The first line only, without URLs: an RPC address may carry a key. */
const short = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0]!.replace(/https?:\/\/\S+/g, "<url>").slice(0, 200);
