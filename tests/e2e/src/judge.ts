// pnpm --filter @postdated/e2e test:judge: is the live site fit for a judge right now? Opens every page in Chrome
// and checks the services and the tap. Sends nothing and claims nothing. Needs Chrome and no secret.
// With --full it also plays all nine steps of the try page, which takes 5,000 test USDC from the tap.
//   TRY_URL       the site, default https://postdated-cyan.vercel.app
//   SERVICES_URL  the services API, default https://api-postdated.hirving.dev
import { readFileSync } from "node:fs";
import { Postdated, networkFrom, type Deployments } from "@postdated/sdk";
import { chromium, type Browser, type Page } from "playwright-core";

const root = new URL("../../../", import.meta.url).pathname;
const site = new URL(process.env.TRY_URL || "https://postdated-cyan.vercel.app").origin;
const services = (process.env.SERVICES_URL || "https://api-postdated.hirving.dev").replace(/\/+$/, "");
const FULL = process.argv.includes("--full");
const dep = JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")) as Deployments & { contracts: Record<string, { id: string }> };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const minutes = (at?: number) => (at ? (Date.now() - at) / 60_000 : Infinity);

/** What a visitor waits at most for a page to finish loading. */
const PAGE_MS = 15_000;
/** Ten visitors' worth of test USDC. Below this the tap needs restocking. */
const TAP_FLOOR = 50_000n * 10_000_000n;
/** The guardian loops every few seconds and the house bot every 10 minutes. */
const GUARDIAN_MAX_MIN = 3;
const HOUSE_MAX_MIN = 25;
const STORY_MS = 7 * 60_000;

const problems: string[] = [];
async function check(name: string, run: () => Promise<string>) {
  for (let attempt = 1; ; attempt++) {
    try {
      console.log(`ok    ${name}: ${await run()}`);
      return;
    } catch (e) {
      const why = (e instanceof Error ? e.message : JSON.stringify(e)).split("\n")[0].slice(0, 300);
      // One slow answer from testnet isn't an outage: only a problem seen twice in a row counts.
      if (attempt === 1) {
        console.log(`retry ${name}: ${why}`);
        await sleep(5000);
        continue;
      }
      console.log(`FAIL  ${name}: ${why}`);
      problems.push(name);
      return;
    }
  }
}
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

async function openPage(browser: Browser, path: string, width: number): Promise<string> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "en-US" });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const started = Date.now();
    const response = await page.goto(site + path, { waitUntil: "domcontentloaded", timeout: PAGE_MS });
    expect(response?.status() === 200, `answered ${response?.status()}`);
    await page.locator("main").first().waitFor({ timeout: PAGE_MS });
    await page.waitForFunction(() => !document.body.innerText.includes("Reading…"), null, { timeout: PAGE_MS }).catch(() => {
      throw new Error(`still loading after ${PAGE_MS / 1000} s`);
    });
    const took = Date.now() - started;
    await sleep(1500);
    const failed = page.locator(".pd-notice--failed");
    if (await failed.count()) throw new Error(`shows a failure: ${await failed.first().innerText()}`);
    expect(errors.length === 0, `page error: ${errors[0]}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow <= 0, `scrolls sideways by ${overflow} px`);
    if (path === "/try") {
      const html = await page.content();
      for (const name of ["cheque", "pool", "tap", "venue"]) expect(html.includes(dep.contracts[name].id), `uses a different ${name} contract from deployments/testnet.json`);
      expect(await page.locator(".pd-try__action .pd-btn__face").first().isEnabled(), "the first button can't be pressed");
    }
    return `ready in ${(took / 1000).toFixed(1)} s`;
  } finally {
    await context.close();
  }
}

/** Presses the step's main button until the page moves on to the next step, up to the bank step. */
async function playStory(page: Page): Promise<string> {
  const started = Date.now();
  const step = async () => Number((await page.locator(".pd-try__eyebrow").innerText()).match(/\d+/)?.[0]);
  const button = page.locator(".pd-try__action .pd-btn__face").first();
  await page.goto(`${site}/try`);
  let pressed = "";
  for (;;) {
    const now = await step();
    if (now === 9) break;
    if (Date.now() - started > STORY_MS) throw new Error(`stuck on step ${now}`);
    if (await page.locator(".pd-notice--failed").count()) throw new Error(`step ${now} failed: ${await page.locator(".pd-notice--failed").first().innerText()}`);
    // One press a step. The drill in step 8 has two buttons, one after the other: start, then continue.
    if ((await button.count()) && (await button.isEnabled())) {
      const press = now === 8 ? `8 ${await button.innerText()}` : String(now);
      if (press !== pressed) {
        await button.click();
        pressed = press;
      }
    }
    await sleep(1000);
  }

  // Step 9: the anchor's form opens in a window and takes any test details.
  const [form] = await Promise.all([page.context().waitForEvent("page", { timeout: 30_000 }), button.click()]);
  await form.waitForURL(/stellar\.org/, { timeout: 40_000 });
  const inputs = form.locator("input");
  await inputs.first().waitFor({ timeout: 20_000 });
  for (const input of await inputs.all()) {
    const id = `${await input.getAttribute("id")} ${await input.getAttribute("name")} ${await input.getAttribute("type")}`;
    await input.fill(/mail/i.test(id) ? "test@example.com" : /account/i.test(id) ? "000123456" : /amount/i.test(id) ? "10" : "Test");
  }
  await form.getByRole("button", { name: /submit/i }).click();
  await page.locator(".pd-bank__line", { hasText: "completed" }).waitFor({ timeout: 120_000 });
  return `nine steps in ${Math.round((Date.now() - started) / 1000)} s`;
}

console.log(`${site} at ${new Date().toISOString()}`);
const pd = new Postdated(networkFrom(dep));
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });

await Promise.all([
  check("services", async () => {
    const r = await fetch(`${services}/api/health`, { signal: AbortSignal.timeout(10_000) });
    expect(r.ok, `health answered ${r.status}`);
    const h = (await r.json()) as { ok: boolean; guardian?: { lastLoopAt?: number }; demoAdmin?: string; house?: { lastRunAt?: number }; venue?: { id: string } };
    expect(h.ok, "health says not ok");
    expect(minutes(h.guardian?.lastLoopAt) < GUARDIAN_MAX_MIN, `the guardian last ran ${minutes(h.guardian?.lastLoopAt).toFixed(0)} min ago`);
    expect(minutes(h.house?.lastRunAt) < HOUSE_MAX_MIN, `the house bot last ran ${minutes(h.house?.lastRunAt).toFixed(0)} min ago`);
    expect(h.demoAdmin === "on", "the put-on-ice button is off");
    expect(h.venue?.id === dep.contracts.venue.id, "the services use a different venue");
    return "guardian, house bot and put-on-ice are up";
  }),
  check("tap", async () => {
    const stash = await pd.tapStash();
    const usdc = (stash / 10_000_000n).toLocaleString("en-US");
    expect(stash >= TAP_FLOOR, `only ${usdc} test USDC left; run just stock-tap`);
    return `${usdc} test USDC, about ${stash / (5_000n * 10_000_000n)} full runs`;
  }),
]);

const pages: [string, number][] = [["/", 1440], ["/try", 1440], ["/cheques", 1440], ["/pool", 1440], ["/write", 1440], ["/request", 1440], ["/write?pay=many", 1440], ["/agent", 1440], ["/proofs", 1440], ["/", 390], ["/try", 390]];
for (let i = 0; i < pages.length; i += 4) {
  await Promise.all(pages.slice(i, i + 4).map(([path, width]) => check(`${path} at ${width} px`, () => openPage(browser, path, width))));
}

if (FULL) {
  if (problems.length) console.log("skip  the story: fix the problems above first");
  else {
    // Not retried: each run takes 5,000 test USDC from the tap.
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, locale: "en-US" });
    try {
      console.log(`ok    the story: ${await playStory(await context.newPage())}`);
    } catch (e) {
      console.log(`FAIL  the story: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      problems.push("the story");
    }
  }
}
await browser.close();
if (problems.length) {
  console.error(`\nNOT READY: ${problems.join(", ")}`);
  process.exit(1);
}
console.log("\nReady for a visitor.");
