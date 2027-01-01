// pnpm --filter @postdated/e2e test:agent-page: a visitor's own wallet lets a local agent write cheques, on testnet.
// The terminal command makes the agent's key and prints a link; the wallet approves on the page; the terminal and a running
// MCP server find the allowance on chain by themselves. Then the agent asks for more than it may do alone and the wallet says
// no and yes; then new limits, and Stop. Runs from a copy of the built command
// in a temporary folder, so your own agent.env isn't touched. Takes one 2,500 test USDC grant. Needs Chrome.
//   TRY_URL    the site, default http://localhost:5291
//   SHOTS_DIR  if set, saves a screenshot of each state there
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Keypair, Postdated, networkFrom, usdc } from "@postdated/sdk";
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

const home = mkdtempSync(join(tmpdir(), "postdated-agent-"));
cpSync(`${root}packages/mcp/dist`, join(home, "dist"), { recursive: true });
const command = (name: string, ...args: string[]) => {
  const p = spawn(process.execPath, ["--no-deprecation", join(home, "dist/owner.mjs"), name, ...args], { env: { ...process.env, POSTDATED_SITE: site } });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  const ended = new Promise<number | null>((r) => p.on("close", r));
  return { p, ended, text: () => out };
};
const until = async <T>(what: string, read: () => T | undefined | false | Promise<T | undefined | false>, ms = TX_MS): Promise<T> => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) {
    const v = await read();
    if (v) return v;
  }
  throw new Error(`timed out: ${what}`);
};

const wallet = Keypair.random();
let approve = true;
function answer(m: { type: string; transactionXdr?: string; accountToSign?: string }) {
  const publicKey = wallet.publicKey();
  if (m.type === "REQUEST_CONNECTION_STATUS") return { isConnected: true };
  if (m.type === "REQUEST_ALLOWED_STATUS") return { isAllowed: true };
  if (m.type === "REQUEST_PUBLIC_KEY" || m.type === "REQUEST_ACCESS") return { publicKey };
  if (m.type === "REQUEST_NETWORK_DETAILS") return { networkDetails: { network: "", networkUrl: "", networkPassphrase: net.passphrase } };
  if (m.type === "SUBMIT_TRANSACTION") {
    if (!approve) return { apiError: { code: -4, message: "The user rejected this request." } };
    const tx = TransactionBuilder.fromXDR(m.transactionXdr!, net.passphrase);
    tx.sign(wallet);
    return { signedTransaction: tx.toXDR(), signerAddress: publicKey };
  }
  return {};
}

const connect = command("connect");
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
let tools: Client | undefined;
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
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  // From another page, as a pasted link opens: only the hash changing would make the page reload itself.
  const visit = async (url: string) => {
    await page.goto("about:blank");
    await page.goto(url);
  };
  const shot = async (name: string) => {
    if (!process.env.SHOTS_DIR) return;
    for (const [w, h, scheme] of [[1440, 900, "light"], [390, 844, "dark"]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}-${w}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} fits ${w} px`);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
  };

  await page.goto(`${site}/agent`);
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: site });
  const copied = async (name: string) => {
    await button(name).click();
    await page.getByText(/^(Commands|Instructions) copied\./).waitFor();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  expect(/git clone[\s\S]*agent:connect\n[\s\S]*claude mcp add/.test(await copied("CLI")), "CLI copies the commands");
  expect(/^Set up the Postdated tools[\s\S]*never open/.test(await copied("Agent")), "Agent copies instructions for an assistant");
  await shot("1-no-agent");

  const link = await until("the link", () => /https?:\S+\/agent#agent=G\w{55}/.exec(connect.text())?.[0]).catch((e: Error) => {
    throw new Error(`${e.message}. The terminal said: ${connect.text()}`);
  });
  const agent = link.split("=")[1]!;
  await visit(link);
  await page.locator(".pd-write__anon").getByRole("button", { name: "Connect wallet" }).click();
  await button("Set up wallet").click();
  await page.getByText("Your wallet holds 2,500.00 USDC.").waitFor({ timeout: 2 * TX_MS });
  expect((await page.getByLabel("The agent's account").inputValue()) === agent, "the link filled in the agent's account");

  await page.getByLabel("Most for one cheque").fill("300");
  await page.getByText("It can't be less than one cheque.").waitFor();
  await page.getByLabel("USDC it can use in total").fill("2501");
  expect(await button("Allow this agent").isDisabled(), "limits the contract would refuse can't be sent");
  await page.getByLabel("USDC it can use in total").fill("1000");
  await page.getByLabel("Most for one cheque").fill("100");
  await shot("2-form");

  approve = false;
  await button("Allow this agent").click();
  await page.getByText("It wasn't approved in your wallet. Nothing was sent.").waitFor({ timeout: TX_MS });
  approve = true;
  await button("Allow this agent").click();
  await page.getByText("Your agent can write cheques now").waitFor({ timeout: TX_MS });
  await page.getByText("1,000.00 USDC left").waitFor({ timeout: TX_MS });
  await shot("3-allowed");
  expect((await Promise.race([connect.ended, new Promise((r) => setTimeout(() => r("late"), 40_000))])) === 0, "the terminal found the allowance by itself");
  expect(connect.text().includes(wallet.publicKey()) && !/\bS[A-Z2-7]{55}\b/.test(connect.text()), "it names the wallet and prints no key");

  tools = new Client({ name: "e2e", version: "1" });
  await tools.connect(new StdioClientTransport({ command: process.execPath, args: [join(home, "dist/main.mjs")], env: { POSTDATED_SITE: site }, stderr: "ignore" }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await tools!.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0]!.text;
    return { error: !!r.isError, text, data: r.isError ? undefined : JSON.parse(text) };
  };
  const pay = { to: wallet.publicKey(), due_in_days: 90, memo: "Research" };
  const account = await call("my_account");
  if (account.error) throw new Error(`my_account: ${account.text}`);
  expect(account.data.allowance.per_cheque === "100.00", "the assistant reads the wallet's limits");
  expect((await call("write_cheque", { ...pay, amount: "150" })).error, "150, over the limit, is refused");
  const paid = await call("write_cheque", { ...pay, amount: "60" });
  expect(!paid.error, `it wrote cheque ${paid.data?.cheque} from the wallet's money`);

  await visit(link);
  await page.getByText("940.00 USDC left").waitFor({ timeout: TX_MS });
  await page.getByText(`Cheque ${paid.data.cheque} to ${wallet.publicKey().slice(0, 4)}`).waitFor({ timeout: TX_MS });
  await page.getByText("Research").waitFor();
  expect(true, "the agent's page shows the cheque it wrote");
  await shot("6-activity");

  // More than one cheque an hour: the agent asks, and only the wallet answers.
  const asked = await call("write_cheque", { ...pay, amount: "20", memo: "Proofread" });
  if (asked.error) throw new Error(`write_cheque: ${asked.text}`);
  expect(asked.data.written === false && asked.data.approve_or_decline_at === link, "a second cheque within the hour is only asked for, with a link to the page");
  await page.getByText("Your agent asks for your approval").waitFor({ timeout: TX_MS });
  await page.getByText("20.00 USDC in all").waitFor();
  expect(await page.getByRole("link", { name: wallet.publicKey(), exact: true }).isVisible(), "the open page shows the request, with the whole account");
  await shot("8-one");
  approve = false;
  await button("Approve request").click();
  await page.getByText("It wasn't approved in your wallet. Nothing was sent.").waitFor({ timeout: TX_MS });
  approve = true;
  await button("Decline request").click();
  await page.getByText("Nothing was written.").waitFor({ timeout: TX_MS });
  expect((await call("check_request")).data.answer === "declined", "declined in the wallet, and the assistant can tell");
  expect(/declined exactly this/.test((await call("write_cheque", { ...pay, amount: "20", memo: "Proofread" })).text), "it can't ask for the same again unprompted");

  const third = Keypair.random();
  await pd.friendbot(third.publicKey());
  await pd.trustUsdc(third);
  const list = [
    { ...pay, amount: "50", memo: "Design, part 1" },
    { ...pay, amount: "55", memo: "Design, part 2" },
    { ...pay, to: third.publicKey(), amount: "15", memo: "Translate" },
  ];
  expect((await call("write_cheques", { payments: [...list, { ...pay, amount: "101" }] })).error, "a list with one cheque over the limit can't even be asked for");
  await call("write_cheques", { payments: list.slice(1) });
  await page.getByText("70.00 USDC in all").waitFor({ timeout: TX_MS });
  expect(/still waiting/.test((await call("write_cheques", { payments: list })).text), "a second request can't silently push out the first");
  await call("write_cheques", { payments: list, replace_request: true });
  await page.getByText("Your agent sent a new request").waitFor({ timeout: TX_MS });
  expect((await button("Approve request").count()) === 0 && (await page.getByText("70.00 USDC in all").isVisible()), "a replaced list doesn't change under the owner's eyes, and can't be approved");
  await shot("9-replaced");
  await button("Show the new request").click();
  await page.getByText("120.00 USDC in all").waitFor();
  await page.getByText(/gets 105\.00 USDC in all from this list/).waitFor();
  expect(true, "the page warns about one payment cut in two");
  await shot("10-list");
  await page.goto(`${site}/agent`);
  await page.getByText("Waiting for your approval: 120.00 USDC").waitFor({ timeout: TX_MS });
  await shot("11-flag");
  await page.getByRole("link", { name: "Review request" }).click();
  await button("Approve request").click({ timeout: TX_MS });
  await page.getByText("Approved, and written").waitFor({ timeout: TX_MS });
  const told = await call("check_request");
  expect(told.data.answer === "approved" && told.data.written.length === 3, "one signature wrote all three, and the assistant knows their numbers");
  const theirs = await pd.getCheques(told.data.written.map((w: { cheque: string }) => BigInt(w.cheque)));
  expect(theirs[2]!.holder === third.publicKey() && BigInt(theirs[2]!.amount) === usdc(15), "each went to the right person");
  await page.getByText("820.00 USDC left").waitFor({ timeout: TX_MS });
  await page.getByText("You approved a request").waitFor({ timeout: TX_MS });
  await page.getByText("You declined a request").waitFor();
  await shot("12-approved");
  expect(/already approved/.test((await call("write_cheques", { payments: list })).text), "an approved list isn't written twice");

  await page.goto(`${site}/agent`);
  await button("Set up another agent").waitFor({ timeout: TX_MS });
  expect((await button("CLI").count()) === 0, "with an agent at work, the setup buttons wait behind Set up another agent");
  await shot("7-list");
  await button("Set up another agent").click();
  expect((await copied("CLI")).includes("agent:connect --name research"), "another agent's commands give it a name");
  const second = command("connect", "--name", "research");
  const secondLink = await until("the second agent's link", () => /#agent=(G\w{55})/.exec(second.text())?.[1]);
  second.p.kill();
  const other = new Client({ name: "e2e", version: "1" });
  await other.connect(new StdioClientTransport({ command: process.execPath, args: [join(home, "dist/main.mjs")], env: { POSTDATED_AGENT: "research" }, stderr: "ignore" }));
  const r = await other.callTool({ name: "my_account", arguments: {} });
  await other.close();
  expect(secondLink !== agent && (r.content as { text: string }[])[0]!.text.includes(secondLink), "a second, named agent has its own key beside the first");
  await button("Cancel").click();
  await page.getByRole("link", { name: "Manage agent" }).click();
  await page.getByRole("heading", { name: `Agent ${agent.slice(0, 4)}` }).waitFor({ timeout: TX_MS });
  expect((await page.getByLabel("USDC it can use in total").count()) === 0, "coming back shows its limits, not a form that would replace them");
  await button("Change limits").click();
  expect((await page.getByLabel("USDC it can use in total").inputValue()) === "820", "Change limits starts from the limits it has");
  await page.getByLabel("Most for one cheque").fill("200");
  await shot("4-change");
  await button("Set new limits").click();
  await page.getByText("Your agent can write cheques now").waitFor({ timeout: 2 * TX_MS });
  expect((await call("my_account")).data.allowance.per_cheque === "200.00", "the running assistant follows the new limits, with no restart");
  // Limits are new and nothing was written under them, so one goes through alone, and the next needs the wallet.
  expect((await call("write_cheque", { ...pay, amount: "150" })).data?.cheque !== undefined, "150 is written under the new limits");
  await page.getByText("Limits changed").waitFor({ timeout: TX_MS });
  await page.reload();
  await page.getByText("670.00 USDC left").waitFor({ timeout: TX_MS });
  await button("Stop agent").click();
  await shot("5-stop");
  await button("Stop agent").click();
  await page.getByText("670.00 USDC left").waitFor({ state: "detached", timeout: TX_MS });
  await until("the money back", async () => (await pd.usdcBalance(wallet.publicKey())) === usdc(2170), 30_000);
  await page.getByText("670.00 USDC is back in your wallet.").waitFor();
  const proof = await page.locator(".pd-notice .pd-write__tx a").getAttribute("href");
  expect(/\/tx\/[0-9a-f]{64}$/.test(proof ?? ""), "Stop returned the other 670 to the wallet, and the page says so with its transaction");
  await page.locator(".pd-list").getByText("Agent stopped").waitFor({ timeout: TX_MS });
  await page.getByText(`Cheque ${paid.data.cheque} to`).waitFor();
  await shot("13-stopped");
  await page.goto(`${site}/agent`);
  await page.getByRole("heading", { name: "Past agents" }).waitFor({ timeout: TX_MS });
  await shot("14-past");
  await page.getByRole("link", { name: "See activity" }).click();
  await page.getByText("Stopped. It can't write cheques.").waitFor({ timeout: TX_MS });
  await page.getByText(`Cheque ${paid.data.cheque} to`).waitFor({ timeout: TX_MS });
  expect((await page.getByLabel("USDC it can use in total").count()) === 0, "a stopped agent keeps its page, with everything it did");
  await button("Allow it again").click();
  expect((await page.getByLabel("Most for one cheque").inputValue()) === "200", "allowing it again starts from its old limits");
  const after = await call("write_cheque", { ...pay, amount: "10" });
  expect(after.error && /closed/.test(after.text), `a stopped agent is refused: ${after.text}`);
  const limits = command("limits");
  expect((await limits.ended) === 0 && limits.text().includes("/agent#agent="), "agent:limits sends the owner to the page");
  expect(errors.length === 0, `no page errors ${errors.join("; ")}`);
} finally {
  connect.p.kill();
  await tools?.close();
  await browser.close();
  rmSync(home, { recursive: true, force: true });
}
