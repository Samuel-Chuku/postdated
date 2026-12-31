// pnpm --filter @postdated/e2e test:try-team: on the try page a visitor picks "Several people" in step 2, one press writes
// three cheques, and the story carries on with the first. The others are cashed, settled and tested in place, from the
// list. A second, slow visitor lets every cheque pay by itself and must still reach the end.
// Needs Chrome and no secret. Takes 10,000 test USDC from the tap and about 6 minutes.
//   TRY_URL    the site, default http://localhost:5291
//   VISITOR    busy or slow, to play one of them only
//   SHOTS      a folder to save screenshots in, off by default
import { chromium } from "playwright-core";

const site = new URL(process.env.TRY_URL || "http://localhost:5291").origin;
const browser = await chromium.launch({ channel: "chrome" });
const errors: string[] = [];
const expect = (ok: boolean, what: string) => {
  if (!ok) throw new Error(what);
};
const visitor = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en-US" })).newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  const press = (name: string, timeout = 90_000) => page.locator(".pd-try__action").getByRole("button", { name, exact: true }).click({ timeout });
  /** One cheque of the list, opened. */
  const cheque = async (id: string) => {
    const item = page.locator(".pd-board__item", { hasText: id });
    const row = item.locator(".pd-board__row");
    if ((await row.getAttribute("aria-expanded")) !== "true") await row.click();
    return { row, press: (name: string, timeout = 60_000) => item.getByRole("button", { name, exact: true }).click({ timeout }), says: (text: string, timeout = 60_000) => item.getByText(text).first().waitFor({ timeout }) };
  };
  const story = (text: string, timeout = 90_000) => page.locator(".pd-story").getByText(text).first().waitFor({ timeout });
  const writeThree = async () => {
    await page.goto(`${site}/try`);
    await press("Set up accounts");
    await page.getByRole("radio", { name: "Several people", exact: true }).click({ timeout: 90_000 });
    await press("Write cheques");
    await page.getByText("3 cheques written in one transaction").waitFor({ timeout: 60_000 });
    return page.locator(".pd-try__team .pd-list__no").allInnerTexts();
  };
  return { page, press, cheque, story, writeThree };
};
const { page, press, cheque, story } = await visitor();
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

async function busyVisitor() {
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
  const [first, second, third] = ids as [string, string, string];

  // Ada's second cheque is open already. Three ways to break it, all refused by the live contracts.
  const two = await cheque(second);
  await two.says("Ada can cash it now for");
  await shots("2-written");
  for (const [button, answer] of [
    ["Take it back as Northwind", "Northwind isn't the holder"],
    ["Cash it as the saver", "the saver doesn't hold this one"],
    ["Settle it early", "This cheque isn't due yet"],
  ] as const) {
    await two.press(button);
    await two.says(answer);
  }
  await story(`Northwind tried to take back cheque ${second}`);
  console.log(`ok    cheque ${second}: taking it back, cashing it as someone else and settling it early are all refused`);
  await two.press("Cash now");
  await story(`Ada cashed cheque ${second} now`);
  await two.press("Cash it a second time");
  await two.says("it can't be cashed a second time");
  await shots("3-cashed");
  expect(new URL(page.url()).pathname === "/try", "the list left the try page");
  const three = await cheque(third);
  await three.press("Cash it as Ada");
  await three.says("Ada doesn't hold this one");
  console.log(`ok    cheque ${second} was cashed from the list, and Ada can't cash the saver's ${third}`);

  await press("Cash now");
  await story(`Ada cashed cheque ${first} now`);
  await press("Try to cancel it");
  await story("Northwind tried to cancel");
  // Every refusal so far is a failed transaction anyone can open.
  const attempts = page.locator(".pd-story__row--refused");
  if ((await page.locator(".pd-story__more").count()) > 0) await page.locator(".pd-story__more").click();
  // The last one's transaction may still be on its way.
  await attempts.locator("a").nth(5).waitFor({ timeout: 60_000 }).catch(() => undefined);
  const linked = await attempts.locator("a").count();
  expect(linked === 6 && (await attempts.count()) === 6, `${linked} of ${await attempts.count()} refusals link to their transaction, not 6 of 6`);
  console.log("ok    all six refusals so far link to their failed transaction");
  await press("Run the clock");
  await page.reload();
  await page.getByText("3 cheques written in one transaction").waitFor();
  await press("Settle cheque", 180_000);
  await story(`Cheque ${first} settled`);
  await press("Withdraw");
  await story("The saver withdrew");
  console.log(`ok    the story carries on with cheque ${first}: cashed, cancel refused, settled, saver paid`);

  // The last cheque's date: its own Settle button, pressed in the minute before it pays by itself.
  const last = await cheque(third);
  await last.press("Settle cheque", 300_000);
  await last.says("450.00 USDC went to the saver");
  await last.press("Settle it again");
  await last.says("It can't be paid twice");
  await shots("4-paid");
  console.log(`ok    cheque ${third} was paid once, and settling it again is refused`);
}

/** Reads everything and presses nothing for three minutes: the first cheque is due and paid before step 3 is done. */
async function slowVisitor() {
  const v = await visitor();
  const [first, second, third] = (await v.writeThree()) as [string, string, string];
  await v.story(`Cheque ${first} was paid on its date`, 300_000);
  await v.press("Continue");
  await v.press("Try to cancel it");
  await v.page.getByText("The date came while you were here").waitFor({ timeout: 30_000 });
  await v.page.locator(".pd-try__step").getByText("It can't be paid twice or taken back").waitFor();
  if (process.env.SHOTS) await v.page.screenshot({ path: `${process.env.SHOTS}/5-slow.png`, fullPage: true });
  await v.press("Continue");
  await v.page.getByText("What if Blend gets into trouble?").waitFor();
  await v.story(`Cheque ${second} was paid on its date`, 300_000);
  await v.story(`Cheque ${third} was paid on its date`, 300_000);
  const linked = await v.page.locator(".pd-story__row", { hasText: "was paid on its date" }).locator("a").count();
  expect(linked === 3, `${linked} of 3 payments link to their transaction`);
  console.log(`ok    a slow visitor: cheques ${first}, ${second} and ${third} paid by themselves, each with its transaction, and no step got stuck`);
}

try {
  const only = process.env.VISITOR;
  await Promise.all([only !== "slow" && busyVisitor(), only !== "busy" && slowVisitor()]);
  expect(!errors.length, `page error: ${errors[0]}`);
} catch (e) {
  console.log("FAIL ", e instanceof Error ? e.message.split("\n").slice(0, 4).join(" ") : e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
