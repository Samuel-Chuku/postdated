// The house bot: keeps a live cheque on the landing page. Every 10 minutes it writes one cheque that stays
// Locked and one it cashes now (Held by pool), and settles the house's overdue cheques and the pool's.
// The holder account is derived from the house key, so the services need no second secret.
import { createHash } from "node:crypto";
import { Keypair, Postdated, Status, withTimeout } from "@postdated/sdk";
import { CHEQUE_AMOUNT, dueToSettle, payerIndex, roundOf, ROUND_SECONDS, TERM_DAYS } from "./house-rules.ts";
import { Ring, say } from "./log.ts";

/** Each round's budget: two writes, a cash-out and a few settles. */
const ROUND_BUDGET_MS = 120_000;
/** Check every minute whether a new round has started. */
const TICK_MS = 60_000;
/** XLM the holder account opens with: it pays fees for Cash now and settles. */
const HOLDER_XLM = "2000";

export interface HouseEntry {
  at: number;
  kind: "setup" | "write" | "cash" | "settle" | "failed" | "skip";
  text: string;
  tx?: string;
}

/** A second account of the house's, so the services need no other secret. */
function derivedKey(house: Keypair, label: string): Keypair {
  return Keypair.fromRawEd25519Seed(createHash("sha256").update(house.rawSecretKey()).update(label).digest());
}
export const holderKey = (house: Keypair) => derivedKey(house, "postdated-house-holder");
/** The keeper sends from its own account, so its sequence numbers never clash with the house bot's. */
export const keeperKey = (house: Keypair) => derivedKey(house, "postdated-keeper");

export class House {
  readonly log = new Ring<HouseEntry>(100);
  lastRound?: number;
  lastRunAt?: number;
  lastError?: string;
  private readonly keys: [Keypair, Keypair];
  private ready = false;
  private running = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly pd: Postdated,
    house: Keypair,
  ) {
    this.keys = [house, holderKey(house)];
  }

  get accounts() {
    return this.keys.map((k) => k.publicKey());
  }

  start() {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), TICK_MS);
  }

  stop() {
    clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      await withTimeout(this.pass(), ROUND_BUDGET_MS, "house round");
      this.lastError = undefined;
    } catch (e) {
      this.lastError = e instanceof Error ? e.message.split("\n")[0]!.slice(0, 200) : String(e);
      this.note({ at: Date.now(), kind: "failed", text: this.lastError });
    } finally {
      this.running = false;
    }
  }

  /** Once: the holder account exists with a USDC trustline. The house account must already exist. */
  private async setup() {
    if (this.ready) return;
    const [house, holder] = this.keys;
    if (!(await this.pd.accountExists(holder.publicKey()))) {
      const tx = await this.pd.openWithTrustlines(house, [holder], HOLDER_XLM);
      this.note({ at: Date.now(), kind: "setup", text: `opened the house holder ${holder.publicKey().slice(0, 4)}…`, tx });
    }
    this.ready = true;
  }

  private async pass() {
    await this.setup();
    const now = await this.pd.chainTime();
    this.lastRunAt = Date.now();
    const round = roundOf(now);
    // One pass per round: the minute ticks only notice when a new round starts.
    if (this.lastRound === round) return;
    const house = new Set(this.accounts);

    // Settle first, so this round's payer has the returned money. Bounded: one read of recent cheques.
    const recent = await this.pd.recentCheques({ state: "any", limit: 30, sinceLedgers: 720 });
    const mine = recent.filter((r) => house.has(r.cheque.payer));
    const due = dueToSettle(
      mine.map((r) => ({ id: BigInt(r.cheque.id), due: BigInt(r.cheque.due), open: r.cheque.status === Status.Open, houseHeld: house.has(r.cheque.holder) })),
      now,
    );
    for (const c of due) {
      const s = await this.pd.settle(this.keys[0], c.id);
      this.note({ at: Date.now(), kind: "settle", text: `settled cheque ${c.id}`, tx: s.hash });
    }
    const pooled = await this.pd.settleDue(this.keys[0], 5);
    if (pooled.value > 0) this.note({ at: Date.now(), kind: "settle", text: `the pool settled ${pooled.value} due cheque(s)`, tx: pooled.hash });

    // Idempotent: one pair of cheques per round, checked against the chain as well as memory.
    const roundStart = round * ROUND_SECONDS;
    if (this.lastRound === round || mine.some((r) => r.writtenAt >= roundStart)) {
      this.lastRound = round;
      return;
    }
    const balances = (await Promise.all(this.keys.map((k) => this.pd.usdcBalance(k.publicKey())))) as [bigint, bigint];
    const p = payerIndex(balances);
    const payer = this.keys[p];
    const holder = this.keys[1 - p]!;
    if (balances[p] < CHEQUE_AMOUNT * 2n) {
      this.note({ at: Date.now(), kind: "skip", text: "the house is out of USDC; nothing written" });
      this.lastRound = round;
      return;
    }
    const dueAt = await this.pd.dueIn(TERM_DAYS);
    const locked = await this.pd.write(payer, { to: holder.publicKey(), amount: CHEQUE_AMOUNT, due: dueAt, memo: "House demo cheque" });
    this.note({ at: Date.now(), kind: "write", text: `wrote cheque ${locked.value} (stays locked)`, tx: locked.hash });
    const sold = await this.pd.write(payer, { to: holder.publicKey(), amount: CHEQUE_AMOUNT, due: dueAt, memo: "House demo cheque, cashed now" });
    this.note({ at: Date.now(), kind: "write", text: `wrote cheque ${sold.value} (to cash now)`, tx: sold.hash });
    this.lastRound = round;
    const q = await this.pd.quote(sold.value);
    const cash = await this.pd.cashNow(holder, sold.value, q.price);
    this.note({ at: Date.now(), kind: "cash", text: `cashed cheque ${sold.value} now`, tx: cash.hash });
  }

  private note(e: HouseEntry) {
    this.log.push(e);
    say("house:", e.kind, e.text, e.tx ?? "");
  }
}
