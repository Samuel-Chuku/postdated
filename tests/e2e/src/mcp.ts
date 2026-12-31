// pnpm --filter @postdated/e2e test:mcp: two agents, each with its own copy of the MCP server and its own key, deal with
// each other on testnet using only the tools. The worker asks to be paid, the buyer pays from its allowance, the worker
// checks the money is locked and cashes early. Fresh accounts, no secret. Takes 2,500 test USDC from the tap.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { Keypair, Postdated, networkFrom, setUpWallet, usdc } from "@postdated/sdk";

const pd = new Postdated(networkFrom(JSON.parse(readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"))));
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

async function agentWith(env: Record<string, string>) {
  const client = new Client({ name: "e2e", version: "1" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../../../packages/mcp/dist/main.mjs", import.meta.url))], env, stderr: "ignore" }));
  const raw = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { error: !!r.isError, text: (r.content as { text: string }[])[0]!.text };
  };
  return {
    close: () => client.close(),
    raw,
    call: async (name: string, args: Record<string, unknown> = {}) => {
      const r = await raw(name, args);
      expect(!r.error, `${name}: ${r.text}`);
      return JSON.parse(r.text) as Record<string, any>;
    },
  };
}

const [owner, buyerKey, workerKey] = [Keypair.random(), Keypair.random(), Keypair.random()];
await Promise.all([setUpWallet(pd, owner, () => undefined), ...[buyerKey, workerKey].map(async (k) => (await pd.friendbot(k.publicKey()), pd.trustUsdc(k)))]);
const allowance = await pd.openAllowance(owner, { agent: buyerKey.publicKey(), perCheque: usdc("50"), perDay: usdc("80"), expires: BigInt((await pd.chainTime()) + 86_400), amount: usdc("200") });

const buyer = await agentWith({ POSTDATED_AGENT_SECRET: buyerKey.secret(), POSTDATED_ALLOWANCE_ID: String(allowance.value) });
const worker = await agentWith({ POSTDATED_AGENT_SECRET: workerKey.secret() });
const visitor = await agentWith({ POSTDATED_AGENT_SECRET: "" });
try {
  expect((await buyer.call("my_account")).allowance.largest_cheque_now === "50.00", "the buyer's allowance is wrong");
  const ask = await worker.call("request_payment", { amount: "40", due_in_days: 90, memo: "Summarise 12 papers" });
  console.log(`ok    the worker asked for ${ask.amount} USDC`);

  const terms = { to: ask.to, amount: ask.amount, due_in_days: ask.due_in_days, memo: ask.memo };
  const paid = await buyer.call("write_cheque", terms);
  console.log(`ok    the buyer wrote cheque ${paid.cheque}: ${paid.transaction}`);
  expect((await buyer.raw("write_cheque", terms)).error, "the same cheque was written twice");
  const over = await buyer.raw("write_cheque", { ...terms, amount: "50.01", memo: "More" });
  expect(over.error && /more than the owner allows for one cheque/.test(over.text), `over the limit gave: ${over.text}`);
  console.log("ok    writing it twice, or one over the limit: refused");

  const mine = await worker.call("my_cheques");
  expect(mine.cheques.some((c: { cheque: string }) => c.cheque === paid.cheque), "the worker doesn't see the cheque");
  const seen = await worker.call("check_cheque", { cheque: paid.cheque });
  expect(seen.money_is_locked && seen.payable_to_you && seen.amount_usdc === "40.00", "the worker can't tell the money is locked");
  console.log(`ok    the worker found it: locked, payable to it, ${seen.pays_now_usdc} USDC if cashed now`);
  expect((await buyer.raw("cash_cheque", { cheque: paid.cheque })).error, "the buyer cashed the worker's cheque");
  expect((await visitor.call("check_cheque", { cheque: paid.cheque })).money_is_locked, "a server with no key can't look it up");

  const cashed = await worker.call("cash_cheque", { cheque: paid.cheque });
  expect((await worker.call("my_account")).usdc === cashed.paid_usdc, "the worker wasn't paid");
  console.log(`ok    the worker cashed it now for ${cashed.paid_usdc} USDC: ${cashed.transaction}`);
} finally {
  await Promise.all([buyer.close(), worker.close(), visitor.close()]);
}
const back = await pd.closeAllowance(owner, allowance.value);
expect(back.value === usdc("160"), "the owner didn't get the rest back");
console.log(`ok    the owner closed the allowance and got 160 back: ${back.hash}`);
