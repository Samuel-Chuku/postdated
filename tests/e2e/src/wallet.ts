// pnpm --filter @postdated/e2e test:wallet: the app pages with a visitor's own wallet, on testnet.
// Chrome gets a stand-in for the Varial extension that answers the same messages and signs with throwaway keys.
// It connects, sets up, writes, cashes early, settles, deposits, withdraws and gets paid by Northwind, and checks
// the chain after each. Takes three 2,500 test USDC grants from the tap. Needs Chrome and no secret.
//   TRY_URL    the site, default http://localhost:5291
//   SHOTS_DIR  if set, saves a screenshot of each state there
import { readFileSync } from "node:fs";
import { Keypair, Postdated, Status, networkFrom, usdc, type Deployments } from "@postdated/sdk";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium, type Page } from "playwright-core";

const root = new URL("../../../", import.meta.url).pathname;
const site = new URL(process.env.TRY_URL || "http://localhost:5291").origin;
const shots = process.env.SHOTS_DIR;
const net = networkFrom(JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")) as Deployments);
const pd = new Postdated(net);
const MAINNET = "Public Global Stellar Network ; September 2015";

const [alice, bob] = [Keypair.random(), Keypair.random()];
const wallet = { key: alice, passphrase: MAINNET, approve: false, signed: 0 };
const DECLINED = { apiError: { code: -4, message: "The user rejected this request." } };

function answer(m: { type: string; transactionXdr?: string; networkPassphrase?: string; accountToSign?: string }) {
  const publicKey = wallet.key.publicKey();
  switch (m.type) {
    case "REQUEST_CONNECTION_STATUS":
      return { isConnected: true };
    case "REQUEST_ALLOWED_STATUS":
      return { isAllowed: true };
    case "REQUEST_PUBLIC_KEY":
      return { publicKey };
    case "REQUEST_ACCESS":
      return wallet.approve ? { publicKey } : { publicKey: "", ...DECLINED };
    case "REQUEST_NETWORK_DETAILS":
      return { networkDetails: { network: "", networkUrl: "", networkPassphrase: wallet.passphrase } };
    case "SUBMIT_TRANSACTION": {
      if (!wallet.approve) return DECLINED;
      if (m.accountToSign !== publicKey || m.networkPassphrase !== net.passphrase) throw new Error("the page asked for the wrong account or network");
      const tx = TransactionBuilder.fromXDR(m.transactionXdr!, net.passphrase);
      tx.sign(wallet.key);
      wallet.signed++;
      return { signedTransaction: tx.toXDR(), signerAddress: publicKey };
    }
  }
  return {};
}

function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
  console.log(`ok    ${what}`);
}
const TX_MS = 60_000;
let page!: Page;
const shot = async (name: string) => {
  if (!shots) return;
  await page.screenshot({ path: `${shots}/${name}.png` });
};
const button = (name: string) => page.getByRole("button", { name, exact: true });
/** The wallet changes while the page is in the background, as it does for a real visitor. */
const backToPage = () => page.evaluate(() => void window.dispatchEvent(new Event("focus")));

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
try {
  // Bob's account can hold USDC and has none, so what he gets comes from the cheque.
  const bobReady = pd.friendbot(bob.publicKey()).then(() => pd.trustUsdc(bob));

  const bare = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  page = await bare.newPage();
  await page.goto(`${site}/write`);
  await button("Connect wallet").click();
  await page.getByText("No Stellar wallet found in this browser").waitFor({ timeout: 10_000 });
  await shot("1-missing");
  expect(true, "without a wallet, the page says how to get one");
  await bare.close();

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  await context.exposeFunction("standInWallet", answer);
  await context.addInitScript(() => {
    addEventListener("message", async (e) => {
      if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      const reply = await (window as unknown as { standInWallet: (m: unknown) => Promise<object> }).standInWallet(e.data);
      postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: e.data.messageId, ...reply }, location.origin);
    });
  });
  page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${site}/write`);
  await button("Connect wallet").click();
  await page.getByText("The wallet isn't connected").waitFor();
  wallet.approve = true;
  await button("Connect again").click();
  await page.getByText("Switch your wallet to Testnet").waitFor();
  await shot("2-network");
  expect(true, "a declined connection and a wallet on another network are explained");

  wallet.passphrase = net.passphrase;
  await backToPage();
  await page.getByText("Set up this wallet").waitFor({ timeout: 20_000 });
  await shot("3-setup");
  await button("Set up wallet").click();
  await page.getByText("Your wallet holds 2,500.00 USDC.").waitFor({ timeout: 2 * TX_MS });
  expect((await pd.usdcBalance(alice.publicKey())) === usdc(2500), "setting up gave the wallet 2,500 test USDC");

  await bobReady;
  const write = async (amount: string, days: string) => {
    await page.getByPlaceholder("G…").fill(bob.publicKey());
    await page.getByPlaceholder("Enter amount").fill(amount);
    await page.getByRole("radio", { name: days, exact: true }).click();
    await page.locator(".pd-write__actions .pd-btn__face").first().click();
  };
  wallet.approve = false;
  await write("300", "90");
  await page.getByText("It wasn't approved in your wallet. Nothing was sent.").waitFor({ timeout: TX_MS });
  expect((await pd.usdcBalance(alice.publicKey())) === usdc(2500), "a cheque declined in the wallet locks nothing");
  wallet.approve = true;
  await page.locator(".pd-write__actions .pd-btn__face").first().click();
  const written = async () => {
    await button("Write another").waitFor({ timeout: TX_MS });
    return BigInt((await page.locator(".pd-write__url a").innerText()).split("/").pop()!);
  };
  const first = await written();
  await shot("4-written");
  const c = await pd.getCheque(first);
  expect(c.payer === alice.publicKey() && c.holder === bob.publicKey() && BigInt(c.amount) === usdc(300), `the wallet wrote cheque ${first} for 300 USDC`);

  await button("Write another").click();
  await write("50", "7");
  const second = await written();

  // The payer opens it: nothing to cash and no way to take it back.
  await page.goto(`${site}/cheques/${first}`);
  await page.getByText("Using your wallet").waitFor();
  await page.locator(".pd-chq__sentence").first().waitFor({ timeout: 20_000 });
  expect((await button("Return to payer").count()) === 0 && (await button("Cash now").count()) === 0, "the payer's wallet is offered no way to cancel");

  // Bob's wallet holds it: the page follows the change of account.
  wallet.key = bob;
  await backToPage();
  await button("Cash now").waitFor({ timeout: 20_000 });
  await shot("5-holder");
  await button("Cash now").click();
  await page.getByRole("heading", { name: /^You've been paid 29\d\.\d\d USDC$/ }).waitFor({ timeout: TX_MS });
  await shot("5-paid");
  const paid = await pd.usdcBalance(bob.publicKey());
  expect((await pd.getCheque(first)).holder === net.contracts.pool && paid > usdc(290) && paid < usdc(300), "the holder's wallet cashed it early, for a little under 300");

  // The first page load after it fell due offers Settle, to anyone.
  const due = Number((await pd.getCheque(second)).due);
  while ((await pd.chainTime()) < due) await new Promise((r) => setTimeout(r, 2000));
  await page.goto(`${site}/cheques/${second}`);
  await button("Settle cheque").click({ timeout: 20_000 });
  await page.getByRole("heading", { name: "You've been paid 50.00 USDC" }).waitFor({ timeout: TX_MS });
  expect((await pd.getCheque(second)).status === Status.Settled && (await pd.usdcBalance(bob.publicKey())) === paid + usdc(50), "a cheque that fell due was settled to the holder in full");

  // The list: cheques cashed early count as paid, and a row opens the cheque's page and comes back.
  await page.goto(`${site}/cheques`);
  await page.getByRole("tab", { name: "Paid 2" }).click({ timeout: 20_000 });
  await page.getByText("Paid early").waitFor();
  await shot("5-list");
  await page.locator(`.pd-list__row[href="/cheques/${first}"]`).click();
  await page.getByRole("heading", { name: /^You've been paid 29/ }).waitFor();
  await page.getByRole("link", { name: "Your cheques" }).click();
  await page.getByRole("tab", { name: "Paid 2" }).waitFor();
  expect(new URL(page.url()).pathname === "/cheques", "the list shows both cheques as paid, and each opens on its own page");

  await page.goto(`${site}/pool`);
  await page.getByText("Your wallet holds").waitFor({ timeout: 20_000 });
  await page.getByPlaceholder("Enter amount").first().fill("100");
  await button("Deposit").click();
  await page.getByText("Deposited 100.00.").waitFor({ timeout: TX_MS });
  expect((await pd.sharesOf(bob.publicKey())) > 0n, "the wallet deposited 100 USDC into the pool");
  await page.locator(".pd-poolpage__all").click({ timeout: 20_000 });
  await shot("6-pool");
  await button("Withdraw").click();
  await page.getByText(/^Withdrew /).waitFor({ timeout: TX_MS });
  expect((await pd.sharesOf(bob.publicKey())) === 0n, "and withdrew it all");

  // Northwind pays the wallet: from the Cheques page, with the demo accounts set up on the Write page.
  await page.goto(`${site}/cheques`);
  await page.getByRole("link", { name: "Get paid by Northwind" }).click({ timeout: 20_000 });
  await page.getByText("Want to receive a cheque?").waitFor({ timeout: 20_000 });
  await shot("7-receive");
  await button("Set up demo accounts").click();
  await page.getByText("Northwind holds 2,500.00 USDC.").waitFor({ timeout: 2 * TX_MS });
  await shot("8-northwind");
  const signedBefore = wallet.signed;
  await button("Write cheque").click();
  const gift = await written();
  const g = await pd.getCheque(gift);
  expect(g.holder === bob.publicKey() && g.payer !== bob.publicKey() && BigInt(g.amount) === usdc(250) && wallet.signed === signedBefore, `Northwind wrote cheque ${gift} for 250 USDC to the wallet, which signed nothing`);
  await page.getByRole("link", { name: "Open the cheque" }).click();
  const had = await pd.usdcBalance(bob.publicKey());
  await button("Cash now").click({ timeout: 20_000 });
  await page.getByRole("heading", { name: /^You've been paid 24\d\.\d\d USDC$/ }).waitFor({ timeout: TX_MS });
  const got = (await pd.usdcBalance(bob.publicKey())) - had;
  expect(got > usdc(240) && got < usdc(250), "and the wallet cashed it early");
  // The wallet pays Ada, whose key this tab holds: the page says who is paid and who is acting.
  await page.goto(`${site}/write`);
  await page.getByRole("radio", { name: "My wallet", exact: true }).first().click({ timeout: 20_000 });
  await page.getByRole("radio", { name: "Ada", exact: true }).click();
  await page.getByPlaceholder("Enter amount").fill("20");
  await button("Write cheque").click();
  const toAda = await written();
  await page.getByRole("link", { name: "Open the cheque" }).click();
  await page.getByText("Ada receives now").waitFor({ timeout: 20_000 });
  await page.getByText("You're acting as Ada here.").waitFor();
  await page.getByText("You wrote this cheque.").waitFor();
  await shot("9-acting");
  expect((await pd.getCheque(toAda)).payer === bob.publicKey(), "a cheque to Ada says who is paid, and that this tab acts for Ada");
  await page.goto(`${site}/try`);
  await page.getByRole("heading", { name: "Set up three accounts" }).waitFor({ state: "detached", timeout: 10_000 });
  expect(true, "the story carries on from the accounts the Write page made");
  await page.goto(`${site}/write`);

  await button("Disconnect").click();
  await button("Connect wallet").waitFor();
  await page.reload();
  await button("Connect wallet").waitFor();
  expect((await page.getByText("Using your wallet").count()) === 0, "Disconnect lasts after a reload");
  expect(errors.length === 0, `no page errors${errors.length ? `: ${errors[0]}` : ""}`);
  console.log(`\nAll passed. The wallet signed ${wallet.signed} transactions.`);
} catch (e) {
  await shot("failed").catch(() => undefined);
  for (const n of (await page?.locator(".pd-notice--failed").allInnerTexts().catch(() => [])) ?? []) console.error(`page  ${n.replace(/\s+/g, " ")}`);
  console.error(`FAIL  ${e instanceof Error ? e.message.split("\n").slice(0, 3).join(" ") : String(e)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
