// pnpm --filter @postdated/e2e test:request: a freelancer asks to be paid and a client pays, in two separate browsers.
// Ada's link opens the client's Write page filled in; the cheque reaches Ada's page by itself, and she cashes it.
// Needs Chrome and no secret. Takes 10,000 test USDC from the tap for the two visitors' demo accounts.
//   TRY_URL    the site, default http://localhost:5291
//   SHOTS      a folder to save screenshots in, off by default
import { chromium, type Page } from "playwright-core";

const site = new URL(process.env.TRY_URL || "http://localhost:5291").origin;
const SETUP_MS = 120_000;
const browser = await chromium.launch({ channel: "chrome" });
const visitor = async (width: number, path: string) => {
  const page = await (await browser.newContext({ viewport: { width, height: 1000 }, locale: "en-US" })).newPage();
  page.on("pageerror", (e) => console.log("page error:", e.message));
  await page.goto(site + path);
  return page;
};
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();
const shot = async (page: Page, name: string) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });

try {
  const ada = await visitor(1440, "/request");
  await shot(ada, "1-empty");
  await button(ada, "Set up demo accounts").click();
  await ada.getByText("Ada is this tab's holder account").waitFor({ timeout: SETUP_MS });
  await ada.getByLabel("Amount").fill("250");
  await ada.getByRole("radio", { name: "90", exact: true }).click();
  await ada.getByLabel("Memo").fill("Logo design, invoice 12");
  const link = (await ada.locator(".pd-write__url a").getAttribute("href"))!;
  await button(ada, "Copy").click();
  await ada.getByText("Waiting for your client").waitFor();
  await shot(ada, "2-waiting");
  console.log("ok    Ada's request:", link.replace(site, ""));

  const client = await visitor(390, link.replace(site, ""));
  await client.getByText("You've been asked to pay 250.00 USDC").waitFor();
  await shot(client, "3-asked");
  await button(client, "Set up demo accounts").click();
  await client.getByLabel("Amount").waitFor({ timeout: SETUP_MS });
  const filled = [await client.getByLabel("Amount").inputValue(), await client.getByLabel("Memo").inputValue(), await client.getByLabel("Their Stellar account").inputValue()];
  if (filled[0] !== "250.00" || filled[1] !== "Logo design, invoice 12" || !link.includes(filled[2]!)) throw new Error(`filled in wrong: ${filled.join(" | ")}`);
  await shot(client, "4-filled");
  await button(client, "Write cheque").click();
  await client.getByText(/Cheque \d+ written/).waitFor({ timeout: 60_000 });
  await shot(client, "5-written");
  console.log("ok    the client wrote what was asked");

  await ada.getByText(/Cheque \d+ is yours/).waitFor({ timeout: 60_000 });
  await shot(ada, "6-arrived");
  console.log("ok    it reached Ada's page:", await ada.getByText(/Cheque \d+ is yours/).innerText());
  await ada.getByRole("link", { name: "Open the cheque" }).first().click();
  await button(ada, "Cash now").click({ timeout: 60_000 });
  await ada.getByText(/2[34]\d\.\d\d/).first().waitFor({ timeout: 60_000 });
  await ada.waitForTimeout(12_000);
  await shot(ada, "7-cashed");
  console.log("ok    Ada pressed Cash now on", new URL(ada.url()).pathname);

  const broken = await visitor(1440, "/write#to=GABC&amount=5&days=30");
  await broken.getByText("This request link is broken").waitFor();
  console.log("ok    a broken link says so");
} catch (e) {
  console.log("FAIL ", e instanceof Error ? e.message.split("\n").slice(0, 4).join(" ") : e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
