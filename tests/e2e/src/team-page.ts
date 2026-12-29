// pnpm --filter @postdated/e2e test:team-page: a visitor picks "Several people" on /write, pastes a list, a bad line stops it, and one press
// writes a cheque for everyone. Needs Chrome and no secret. Takes 5,000 test USDC from the tap.
//   TRY_URL    the site, default http://localhost:5291
//   SHOTS      a folder to save screenshots in, off by default
import { chromium } from "playwright-core";

const site = new URL(process.env.TRY_URL || "http://localhost:5291").origin;
const browser = await chromium.launch({ channel: "chrome" });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en-US" })).newPage();
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
const noSideScroll = async (at: string) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) throw new Error(`${at} scrolls sideways by ${over} px`);
};
/** The page as it is now, on a desktop and a phone, light and dark. */
const shots = async (name: string) => {
  for (const [width, scheme] of [[1440, "light"], [1440, "dark"], [390, "light"]] as const) {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(500); // colours fade between light and dark
    await noSideScroll(`${name} at ${width}`);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${width}-${scheme}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ colorScheme: "light" });
};

try {
  await page.goto(`${site}/write`);
  const pick = (name: string) => page.getByRole("radio", { name, exact: true }).click();
  await pick("Several people");
  await page.waitForURL("**/write?pay=many");
  await button("Set up demo accounts").waitFor();
  await shots("1-empty");
  await button("Set up demo accounts").click();
  await button("Fill in an example").click({ timeout: 90_000 });
  const list = page.locator(".pd-input__area");
  const good = await list.inputValue();

  await list.fill(`${good}\nGABC, 5, 30`);
  await page.getByText("This isn't a Stellar account id.").first().waitFor();
  if (await button("Write cheques").isEnabled()) throw new Error("a list with a bad line can be sent");
  await shots("2-bad-line");
  console.log("ok    a bad line stops the list and says why");

  await list.fill(good);
  await pick("One person");
  await page.getByText("Pay to", { exact: true }).first().waitFor();
  await pick("Several people");
  if ((await list.inputValue()) !== good) throw new Error("the list was lost when switching to one person and back");
  await page.getByText("3 cheques, 1,050.50 USDC in all").waitFor();
  await page.waitForFunction(() => Array.from(document.querySelectorAll<HTMLButtonElement>(".pd-write__actions button")).some((b) => !b.disabled), null, { timeout: 30_000 });
  await shots("3-ready");
  await button("Write cheques").click();
  await page.getByText("3 cheques written").waitFor({ timeout: 60_000 });
  await shots("4-written");
  const ids = await page.locator(".pd-team__row .pd-list__no").allInnerTexts();
  console.log(`ok    one press wrote cheques ${ids.join(", ")}`);

  await page.locator(".pd-team__row").nth(2).click();
  await page.getByRole("link", { name: `Open cheque ${ids[2]}` }).click();
  await page.waitForURL(`**/cheques/${ids[2]}`);
  await page.getByText("450.50").first().waitFor({ timeout: 30_000 });
  console.log(`ok    cheque ${ids[2]} has its own page`);
  if (errors.length) throw new Error(`page error: ${errors[0]}`);
} catch (e) {
  console.log("FAIL ", e instanceof Error ? e.message.split("\n").slice(0, 4).join(" ") : e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
