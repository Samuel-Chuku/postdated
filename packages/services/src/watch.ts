// The watch: every 30 minutes, is the live site fit for a visitor? Alerts Discord when it isn't. It reads only:
// it claims, signs and sends no transaction. The browser check stays in tests/e2e/src/judge.ts.
import { withTimeout, type Network, type Postdated } from "@postdated/sdk";
import type { WatchConfig } from "./config.ts";
import { say } from "./log.ts";
import { nextAlert, WATCH_MS, type Problem, type Told } from "./watch-rules.ts";

/** Time for the guardian and the house bot to make their first pass after a start. */
const FIRST_MS = 2 * 60_000;
/** One slow answer isn't an outage: a failed check runs again after this, and only a second failure counts. */
const CONFIRM_MS = 60_000;
const READ_MS = 15_000;
const SEND_MS = 10_000;
const SEND_TRIES = 3;
/** Same limits as tests/e2e/src/judge.ts. */
const TAP_FLOOR = 50_000n * 10_000_000n;
const GUARDIAN_MAX_MIN = 3;
const HOUSE_MAX_MIN = 25;

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Short, and never with a URL in it: the webhook is one. */
export function reason(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === "string" ? e : (JSON.stringify(e) ?? "unknown");
  return text.split("\n")[0]!.replace(/https?:\/\/\S+/g, "<url>").slice(0, 200);
}
function must(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

export class Watch {
  lastRunAt?: number;
  problems: Problem[] = [];
  private told?: Told;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly checks: [string, () => Promise<void>][];

  constructor(
    private readonly pd: Pick<Postdated, "tapStash">,
    private readonly net: Pick<Network, "contracts">,
    private readonly cfg: WatchConfig,
    private readonly get: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = wait,
  ) {
    this.checks = [
      ["The site", () => this.site()],
      ["The services", () => this.services()],
      ["The tap", () => this.tap()],
    ];
  }

  get alerts() {
    return this.cfg.webhook ? "on" : "off";
  }

  start() {
    const tick = async () => {
      await this.once();
      this.timer = setTimeout(tick, WATCH_MS);
    };
    this.timer = setTimeout(tick, FIRST_MS);
  }

  stop() {
    clearTimeout(this.timer);
  }

  /** One pass. Never throws. */
  async once(now = Date.now()): Promise<void> {
    let failed = await this.run(this.checks);
    if (failed.length) {
      await this.sleep(CONFIRM_MS);
      failed = await this.run(this.checks.filter(([name]) => failed.some((p) => p.name === name)));
    }
    this.problems = failed;
    this.lastRunAt = Date.now();
    say("watch:", failed.length ? failed.map((p) => `${p.name}: ${p.why}`).join("; ") : "ready for visitors");

    const alert = nextAlert(this.told, failed, now, this.cfg.site);
    // Unsent alerts leave the state alone, so the next pass tries again.
    if (alert && (await this.send(alert.text))) this.told = alert.told;
  }

  private async run(checks: [string, () => Promise<void>][]): Promise<Problem[]> {
    const found = await Promise.all(
      checks.map(async ([name, check]) => {
        try {
          await check();
          return undefined;
        } catch (e) {
          return { name, why: reason(e) };
        }
      }),
    );
    return found.filter((p) => p !== undefined);
  }

  private async read(url: string, what: string) {
    const r = await this.get(url, { signal: AbortSignal.timeout(READ_MS) });
    must(r.ok, `${what} answered ${r.status}`);
    return r;
  }

  private async site() {
    const [home] = await Promise.all(["/", "/try"].map(async (p) => (await this.read(this.cfg.site + p, p)).text()));
    const src = home!.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1];
    must(!!src, "the page has no script");
    const script = await this.read(this.cfg.site + src, "the script");
    // A missing file is answered with the page itself, so the type matters as well as the 200.
    must(/javascript/.test(script.headers.get("content-type") ?? ""), "the script is missing");
    const code = await script.text();
    const { cheque, pool, tap, venue } = this.net.contracts;
    for (const [name, id] of Object.entries({ cheque, pool, tap, venue })) must(code.includes(id), `it uses a different ${name} contract`);
    must(code.includes(this.cfg.services), "it uses a different services address");
  }

  /** Over the public address, so DNS, HTTPS and the proxy are checked too. */
  private async services() {
    const h = (await (await this.read(`${this.cfg.services}/api/health`, "health")).json()) as {
      ok: boolean;
      guardian?: { lastLoopAt?: number };
      house?: { lastRunAt?: number };
      demoAdmin?: string;
      venue?: { id?: string };
    };
    const ago = (at?: number) => (at ? (Date.now() - at) / 60_000 : Infinity);
    const ran = (at?: number) => (at ? `last ran ${Math.round(ago(at))} min ago` : "hasn't run");
    must(h.ok, "health says not ok");
    must(ago(h.guardian?.lastLoopAt) < GUARDIAN_MAX_MIN, `the guardian ${ran(h.guardian?.lastLoopAt)}`);
    must(ago(h.house?.lastRunAt) < HOUSE_MAX_MIN, `the house bot ${ran(h.house?.lastRunAt)}`);
    must(h.demoAdmin === "on", "the put-on-ice button is off");
    must(h.venue?.id === this.net.contracts.venue, "they use a different venue");
  }

  private async tap() {
    const stash = await withTimeout(this.pd.tapStash(), READ_MS, "the tap's balance");
    must(stash >= TAP_FLOOR, `only ${(stash / 10_000_000n).toLocaleString("en-US")} test USDC left; restock it`);
  }

  /** True once Discord has accepted the message. */
  async send(content: string): Promise<boolean> {
    if (!this.cfg.webhook) return false;
    for (let attempt = 1; attempt <= SEND_TRIES; attempt++) {
      if (attempt > 1) await this.sleep(5000);
      try {
        const r = await this.get(this.cfg.webhook, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
          signal: AbortSignal.timeout(SEND_MS),
        });
        if (r.ok) return true;
        say(`watch: Discord answered ${r.status}`);
      } catch (e) {
        say("watch: the alert wasn't sent:", reason(e));
      }
    }
    return false;
  }
}
