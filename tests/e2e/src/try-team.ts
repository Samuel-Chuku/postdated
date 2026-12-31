// pnpm --filter @postdated/e2e test:try-team: on the try page a visitor picks "Several people" in step 2, one press writes
// three cheques, and the story carries on with the first. Needs Chrome and no secret. Takes 5,000 test USDC from the tap.
//   TRY_URL    the site, default http://localhost:5291
//   SHOTS      a folder to save screenshots in, off by default
import { chromium } from "playwright-core";

const site = new URL(process.env.TRY_URL || "http://localhost:5291").origin;
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en-US" })).newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const press = (name: string, timeout = 90_000) => page.locator(".pd-try__action").getByRole("button", { name, exact: true }).click({ timeout });
const expect = (ok: boolean, what: string) => {
  if (!ok) throw new Error(what);
};
const shots = async (name: string) => {
  for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [390, "light"]] as const) {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(500); // colours fade between light and dark
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(over <= 0, `${name} at ${width} scrolls sideways by ${over} px`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${scheme}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: "light" });
};

try {
  await page.goto(`${site}/try`);
  await press("Set up accounts");
  const pick = (name: string) => page.getByRole("radio", { name, exact: true }).click({ timeout: 90_000 });
  await pick("Several people");
  await page.getByText("3 cheques, 2,000.00 USDC in all").waitFor();
  await shots("1-several");
  await pick("One person");
  expect((await page.locator(".pd-try__team").count()) === 0, "the list stays after going back to one person");
  await pick("Several people");
  await press("Write cheques");
  await page.getByText("3 cheques written in one transaction").waitFor({ timeout: 60_000 });
  const ids = await page.locator(".pd-try__team .pd-list__no").allInnerTexts();
  expect(new Set(ids).size === 3 && ids.every((id) => /^\d+$/.test(id)), `wrong cheque numbers: ${ids.join(", ")}`);
  console.log(`ok    one press wrote cheques ${ids.join(", ")}`);
  await page.locator(".pd-breakdown, .pd-quote").first().waitFor({ timeout: 30_000 }).catch(() => undefined);
  await shots("2-written");

  // Each cheque has its own page, where Ada chooses for herself.
  const other = await page.context().newPage();
  await other.goto(`${site}/cheques/${ids[1]}`);
  await other.getByText("350.00").first().waitFor({ timeout: 30_000 });
  await other.close();
  console.log(`ok    cheque ${ids[1]} has its own page`);

  await press("Cash now");
  await page.getByText(`Ada cashed cheque ${ids[0]} now`).waitFor({ timeout: 90_000 });
  await press("Try to cancel it");
  await page.getByText("Refused by the contract").first().waitFor({ timeout: 30_000 });
  await press("Run the clock");
  await page.reload();
  await page.getByText("3 cheques written in one transaction").waitFor();
  await press("Settle cheque", 180_000);
  await page.getByText(`Cheque ${ids[0]} settled`).waitFor({ timeout: 60_000 });
  await press("Withdraw");
  await page.getByText("The saver withdrew").waitFor({ timeout: 60_000 });
  console.log(`ok    the story carries on with cheque ${ids[0]}: cashed, cancel refused, settled, saver paid`);
  expect(!errors.length, `page error: ${errors[0]}`);
} catch (e) {
  console.log("FAIL ", e instanceof Error ? e.message.split("\n").slice(0, 4).join(" ") : e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
