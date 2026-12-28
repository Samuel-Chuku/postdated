import { describe, expect, it, vi } from "vitest";
import { nextAlert, REMIND_MS } from "../src/watch-rules.ts";
import { reason, Watch } from "../src/watch.ts";

const SITE = "https://site.test";
const API = "https://api.test";
const HOOK = "https://hook.test/secret-token";
const contracts = { cheque: "CHEQUE", pool: "POOL", tap: "TAP", venue: "VENUE", usdc: "USDC" };

/** A healthy world; each test breaks one part of it. */
function world(webhook: string | undefined = HOOK) {
  const w = {
    code: `${Object.values(contracts).join()} ${API}`,
    type: "application/javascript",
    stash: 100_000n * 10_000_000n,
    health: () => ({ ok: true, guardian: { lastLoopAt: Date.now() }, house: { lastRunAt: Date.now() }, demoAdmin: "on", venue: { id: "VENUE" } }) as object,
    hook: () => new Response(null, { status: 204 }),
    sent: [] as string[],
    slept: vi.fn(async () => {}),
  };
  const get = (async (url: string, init?: RequestInit) => {
    if (url === HOOK) {
      w.sent.push((JSON.parse(String(init?.body)) as { content: string }).content);
      return w.hook();
    }
    if (url === `${API}/api/health`) return Response.json(w.health());
    if (url.endsWith(".js")) return new Response(w.code, { headers: { "content-type": w.type } });
    return new Response('<script type="module" crossorigin src="/assets/index-1.js"></script>');
  }) as typeof fetch;
  const watch = new Watch({ tapStash: async () => w.stash }, { contracts } as never, { site: SITE, services: API, webhook }, get, w.slept);
  return { w, watch };
}

describe("when the watch speaks up", () => {
  const down = [{ name: "The tap", why: "low" }];

  it("says nothing while all is well", () => {
    expect(nextAlert(undefined, [], 0, SITE)).toBeUndefined();
  });

  it("alerts once, then reminds only after the reminder time", () => {
    const { told } = nextAlert(undefined, down, 1000, SITE)!;
    expect(nextAlert(told, down, 1000 + REMIND_MS - 1, SITE)).toBeUndefined();
    expect(nextAlert(told, down, 1000 + REMIND_MS, SITE)?.text).toContain("still isn't");
  });

  it("alerts at once when something new breaks", () => {
    const { told } = nextAlert(undefined, down, 0, SITE)!;
    expect(nextAlert(told, [...down, { name: "The site", why: "gone" }], 1, SITE)?.text).toContain("The site: gone");
  });
});

describe("a watch pass", () => {
  it("finds a healthy site ready and sends nothing", async () => {
    const { w, watch } = world();
    await watch.once();
    expect(watch.problems).toEqual([]);
    expect(w.sent).toEqual([]);
  });

  it("ignores a problem that is gone on the second look", async () => {
    const { w, watch } = world();
    w.stash = 0n;
    w.slept.mockImplementation(async () => void (w.stash = 100_000n * 10_000_000n));
    await watch.once();
    expect(watch.problems).toEqual([]);
    expect(w.sent).toEqual([]);
  });

  it("alerts once for an outage and once when it's over", async () => {
    const { w, watch } = world();
    w.health = () => ({ ok: true, guardian: { lastLoopAt: Date.now() - 10 * 60_000 }, demoAdmin: "on", venue: { id: "VENUE" } });
    await watch.once();
    await watch.once();
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]).toContain("the guardian last ran 10 min ago");
    w.health = world().w.health;
    await watch.once();
    expect(w.sent).toHaveLength(2);
    expect(w.sent[1]).toContain("again");
  });

  it("tries again at the next pass when Discord refuses, after a bounded number of tries", async () => {
    const { w, watch } = world();
    w.stash = 0n;
    w.hook = () => new Response(null, { status: 500 });
    await watch.once();
    expect(w.sent).toHaveLength(3);
    w.hook = () => new Response(null, { status: 204 });
    await watch.once();
    expect(w.sent).toHaveLength(4);
  });

  it("catches a missing build and a build on other contracts", async () => {
    const { w, watch } = world();
    w.type = "text/html";
    await watch.once();
    expect(watch.problems[0]?.why).toBe("the script is missing");
    w.type = "application/javascript";
    w.code = w.code.replace("POOL", "OLD");
    await watch.once();
    expect(watch.problems[0]?.why).toBe("it uses a different pool contract");
  });

  it("still runs without a webhook, and never repeats a URL from an error", async () => {
    const { w, watch } = world("");
    w.stash = 0n;
    await watch.once();
    expect(watch.alerts).toBe("off");
    expect(watch.problems).toHaveLength(1);
    expect(reason(new Error(`failed to fetch ${HOOK}`))).toBe("failed to fetch <url>");
  });
});
