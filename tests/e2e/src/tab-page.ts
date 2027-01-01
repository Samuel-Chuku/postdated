// pnpm --filter @postdated/e2e test:tab-page: one agent buys from another by tab, on testnet, each with its own copy of the
// MCP server and only its tools, while the wallet that owns the money watches the agent's page. It approves a second tab
// there, ends the first, and gets the rest back. Fresh accounts; the servers run from a temporary folder, so your own
// agent isn't touched. Takes one 2,500 test USDC grant. Two minutes of it are the waiting period. Needs Chrome.
//   TRY_URL    the site, default http://localhost:5291
//   SHOTS_DIR  if set, saves a screenshot of each state there
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Keypair, Postdated, networkFrom, setUpWallet, usdc } from "@postdated/sdk";
import { TransactionBuilder } from "@stellar/stellar-sdk";
import { chromium } from "playwright-core";

const root = new URL("../../../", import.meta.url).pathname;
const site = new URL(process.env.TRY_URL || "http://localhost:5291").origin;
const net = networkFrom(JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")));
const pd = new Postdated(net);
const TX_MS = 90_000;
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
  console.log(`ok    ${what}`);
}

const home = mkdtempSync(join(tmpdir(), "postdated-tab-"));
cpSync(`${root}packages/mcp/dist`, join(home, "dist"), { recursive: true });
const [wallet, buyerKey, sellerKey] = [Keypair.random(), Keypair.random(), Keypair.random()];
await Promise.all([setUpWallet(pd, wallet, () => undefined), pd.friendbot(buyerKey.publicKey()), pd.friendbot(sellerKey.publicKey()).then(() => pd.trustUsdc(sellerKey))]);
const expires = BigInt((await pd.chainTime()) + 7 * 86_400);
const { value: allowance } = await pd.openAllowance(wallet, { agent: buyerKey.publicKey(), perCheque: usdc("50"), perDay: usdc("200"), expires, amount: usdc("500") });

async function agentWith(key: Keypair, env: Record<string, string> = {}) {
  const client = new Client({ name: "e2e", version: "1" });
  const start = () => client.connect(new StdioClientTransport({ command: process.execPath, args: [join(home, "dist/main.mjs")], env: { POSTDATED_SITE: site, POSTDATED_AGENT_SECRET: key.secret(), ...env }, stderr: "ignore" }));
  await start();
  const raw = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: !!r.isError, text: (r.content as { text: string }[])[0]!.text };
  };
  return {
    close: () => client.close(),
    raw,
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const r = await raw(name, args);
      if (r.error) throw new Error(`${name}: ${r.text}`);
      return JSON.parse(r.text) as Record<string, any>;
    },
  };
}
const buyer = await agentWith(buyerKey, { POSTDATED_ALLOWANCE_ID: String(allowance), POSTDATED_OWNER: wallet.publicKey() });
let seller = await agentWith(sellerKey);

function answer(m: { type: string; transactionXdr?: string }) {
  const publicKey = wallet.publicKey();
  if (m.type === "REQUEST_CONNECTION_STATUS") return { isConnected: true };
  if (m.type === "REQUEST_ALLOWED_STATUS") return { isAllowed: true };
  if (m.type === "REQUEST_PUBLIC_KEY" || m.type === "REQUEST_ACCESS") return { publicKey };
  if (m.type === "REQUEST_NETWORK_DETAILS") return { networkDetails: { network: "", networkUrl: "", networkPassphrase: net.passphrase } };
  if (m.type !== "SUBMIT_TRANSACTION") return {};
  const tx = TransactionBuilder.fromXDR(m.transactionXdr!, net.passphrase);
  tx.sign(wallet);
  return { signedTransaction: tx.toXDR(), signerAddress: publicKey };
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US" });
  await context.exposeFunction("standInWallet", answer);
  await context.addInitScript(() => {
    addEventListener("message", async (e) => {
      if (e.data?.source !== "FREIGHTER_EXTERNAL_MSG_REQUEST") return;
      const reply = await (window as unknown as { standInWallet: (m: unknown) => Promise<object> }).standInWallet(e.data);
      postMessage({ source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId: e.data.messageId, ...reply }, location.origin);
    });
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    if (!process.env.SHOTS_DIR) return;
    for (const [w, h, scheme] of [[1440, 900, "light"], [1440, 900, "dark"], [390, 844, "light"], [390, 844, "dark"]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}-${w}-${scheme}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits ${w} px, ${scheme}`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
  };

  // ---- the agent opens a tab and uses it ----
  const to = (await seller.call("my_account")).address as string;
  const opened = await buyer.call("open_tab", { to, amount: "5", memo: "Price lookups" });
  const first = opened.tab as string;
  await page.goto(`${site}/agent#agent=${buyerKey.publicKey()}`);
  await page.locator(".pd-write__anon").getByRole("button", { name: "Connect wallet" }).click();
  const row = (id: string) => page.locator(".pd-allow__tabs li", { hasText: `Tab ${id}` });
  await row(first).waitFor({ timeout: TX_MS });
  await page.getByText(`Tab ${first} for ${to.slice(0, 4)}`).waitFor({ timeout: TX_MS });
  expect((await row(first).innerText()).includes("Price lookups") && (await page.getByText("495.00 USDC left").isVisible()), `the owner sees tab ${first}: what it holds, for whom and why`);

  const lines: string[] = [];
  const began = performance.now();
  for (let n = 0; n < 10; n++) {
    const p = await buyer.call("pay_from_tab", { tab: first, amount: "0.01" });
    await seller.call("take_tab_payment", { payment: p.payment, price: "0.01" });
    lines.push(p.payment);
  }
  console.log(`ok    ten payments of 0.01, signed by one agent and checked by the other, ${Math.round((performance.now() - began) / 10)} ms each, no transaction`);
  expect((await seller.raw("take_tab_payment", { payment: lines[9], price: "0.01" })).error, "the last line can't be used twice");
  expect((await buyer.raw("pay_from_tab", { tab: first, amount: "5" })).error, "it can't sign for more than the tab holds");
  await seller.close();
  seller = await agentWith(sellerKey);
  const collected = await seller.call("end_tab", { tab: first, keep_open: true });
  expect(collected.collected_usdc === "0.10", `the service restarted, remembered, and collected all ten at once: ${collected.transaction}`);
  await row(first).getByText("0.10", { exact: true }).waitFor({ timeout: TX_MS });
  await row(first).getByText(/^\d+ (min|sec)/).waitFor({ timeout: TX_MS });
  expect((await row(first).innerText()).includes("It doesn't close by itself"), "its card counts how long it has been open, and says it has no end date");
  await shot("1-open");

  // ---- a second one in the same hour needs the owner ----
  const asked = await buyer.call("open_tab", { to, amount: "20", memo: "Translations" });
  expect(asked.written === false && !!asked.approve_or_decline_at, "a second tab in the hour is only asked for");
  await page.getByText("One tab. The money is set aside only if you approve it.").waitFor({ timeout: TX_MS });
  await shot("2-request");
  await button("Approve request").click();
  await page.getByText("Approved, and opened").waitFor({ timeout: TX_MS });
  const second = (await buyer.call("check_request")).written[0].tab as string;
  await row(second).waitFor({ timeout: TX_MS });
  expect(true, `the owner approved tab ${second} in the wallet`);

  // ---- the service closes that one ----
  const p = await buyer.call("pay_from_tab", { tab: second, amount: "3" });
  await seller.call("take_tab_payment", { payment: p.payment, price: "3" });
  const ended = await seller.call("end_tab", { tab: second });
  expect(ended.collected_usdc === "3.00" && ended.went_back_to_the_payer_usdc === "17.00", `the service closed it: 3 for the work, 17 back to the allowance: ${ended.transaction}`);
  await row(second).waitFor({ state: "detached", timeout: TX_MS });
  await page.getByText("492.00 USDC left").waitFor({ timeout: TX_MS });

  // ---- and the owner ends the first ----
  await button("Stop agent").click();
  await page.getByText(/Its open tabs start closing too/).waitFor();
  await shot("3-stop");
  await button("Keep it").click();
  const late = await buyer.call("pay_from_tab", { tab: first, amount: "0.40" });
  await seller.call("take_tab_payment", { payment: late.payment, price: "0.40" });
  await button("End tab").click();
  await page.getByText(/The service gets 120 seconds/).waitFor();
  await shot("4-ask");
  await button("End tab").click();
  await row(first).getByText(/^Closing\./).waitFor({ timeout: TX_MS });
  await row(first).getByText("Time left to collect").waitFor();
  await shot("5-closing");
  expect((await buyer.raw("pay_from_tab", { tab: first, amount: "0.01" })).error, "the agent can't pay from a tab that is closing");
  await row(first).getByText("0.50", { exact: true }).waitFor({ timeout: TX_MS });
  expect(true, "the service's server noticed by itself and collected its last 0.40 in time");
  const back = button("Bring 4.50 USDC back");
  await back.waitFor({ timeout: 180_000 });
  await shot("6-over");
  await back.click();
  await page.getByText(`Tab ${first} ended. 4.50 USDC came back.`).waitFor({ timeout: TX_MS });
  await page.getByText("496.50 USDC left").waitFor({ timeout: TX_MS });
  const line = page.locator(".pd-allow__event", { hasText: `Tab ${first} for` });
  await line.getByText("0.50 USDC to the service, 4.50 back").waitFor({ timeout: TX_MS });
  await line.locator("summary").click();
  const moves = await line.locator(".pd-allow__moves li").allInnerTexts();
  const wanted = ["Opened with 5.00", "collected 0.10", "Started closing", "collected 0.40", "Closed, 4.50"];
  expect(moves.length === wanted.length && wanted.every((w, n) => moves[n]!.includes(w)), `the tab's line opens on all ${moves.length} of its transactions`);
  await page.getByText("0.50 USDC to the service, 4.50 back").waitFor();
  await shot("7-ended");
  expect((await pd.usdcBalance(to)) === usdc("3.5"), "after the wait the rest came back: 3.50 for the service, 496.50 for the agent");
  expect((await buyer.call("my_tabs")).tabs.length === 0 && (await seller.call("my_tabs")).tabs.length === 0, "neither agent has a tab left");
  expect(errors.length === 0, `no page errors ${errors.join("; ")}`);
} finally {
  await Promise.all([buyer.close(), seller.close()]);
  await browser.close();
  rmSync(home, { recursive: true, force: true });
}
