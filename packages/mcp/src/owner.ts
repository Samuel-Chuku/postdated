// The owner's two commands, on testnet:
//   pnpm --filter @postdated/mcp agent:open [--deposit 1000] [--per-cheque 100] [--per-day 250] [--days 30]
//   pnpm --filter @postdated/mcp agent:close
// open makes a key for the owner and one for the agent, funds the owner with test USDC, and opens the allowance.
// Safe to run again: it carries on where it stopped.
import { parseArgs } from "node:util";
import { Keypair, PostdatedError, formatUsdc, setUpWallet, txUrl, usdc } from "@postdated/sdk";
import { AGENT_ENV, OWNER_ENV, SERVER, client, readEnv, writeEnv } from "./config.ts";

const pd = client();
const DAY = 86_400;

async function open(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { deposit: { type: "string", default: "1000" }, "per-cheque": { type: "string", default: "100" }, "per-day": { type: "string", default: "250" }, days: { type: "string", default: "30" } },
  });
  const [amount, perCheque, perDay, days] = [usdc(values.deposit), usdc(values["per-cheque"]), usdc(values["per-day"]), Number(values.days)];
  if (!(days > 0)) throw new Error("--days must be more than zero");

  const known = readEnv(AGENT_ENV);
  if (known.POSTDATED_ALLOWANCE_ID) return console.log(`Your agent already has allowance ${known.POSTDATED_ALLOWANCE_ID}. Close it first with: pnpm --filter @postdated/mcp agent:close`);
  const ownerSecret = readEnv(OWNER_ENV).POSTDATED_OWNER_SECRET || Keypair.random().secret();
  const agentSecret = known.POSTDATED_AGENT_SECRET || Keypair.random().secret();
  // Saved before any money moves, so a failure halfway never loses a key.
  writeEnv(OWNER_ENV, { POSTDATED_OWNER_SECRET: ownerSecret });
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: "" });
  const [owner, agent] = [Keypair.fromSecret(ownerSecret), Keypair.fromSecret(agentSecret)];

  console.log("Setting up two testnet accounts, the owner's and the agent's. About 30 seconds.");
  await Promise.all([setUpWallet(pd, owner, () => undefined), openAgent(agent)]);
  const r = await pd.openAllowance(owner, { agent: agent.publicKey(), perCheque, perDay, expires: BigInt((await pd.chainTime()) + Math.floor(days * DAY)), amount });
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: String(r.value) });

  console.log(`
Allowance ${r.value} is open: ${formatUsdc(amount)} test USDC, at most ${formatUsdc(perCheque)} a cheque and ${formatUsdc(perDay)} in any 24 hours, for ${days} days.
  owner  ${owner.publicKey()}
  agent  ${agent.publicKey()}
  tx     ${txUrl(pd.net, r.hash)}

Add it to Claude Code:
  claude mcp add postdated -- node ${SERVER}

The keys are in packages/mcp/agent.env and packages/mcp/owner.env, which git ignores. An assistant that can read
your files can read both, so this layout is for testnet.`);
}

/** XLM for fees and a USDC trustline, so it can be paid too. It takes nothing from the tap. */
async function openAgent(agent: Keypair) {
  if (!(await pd.accountExists(agent.publicKey()))) await pd.friendbot(agent.publicKey());
  if (!(await pd.canReceiveUsdc(agent.publicKey()))) await pd.trustUsdc(agent);
}

async function close() {
  const { POSTDATED_AGENT_SECRET: agent = "", POSTDATED_ALLOWANCE_ID: id } = readEnv(AGENT_ENV);
  const secret = readEnv(OWNER_ENV).POSTDATED_OWNER_SECRET;
  if (!id || !secret) return console.log("There's no open allowance here.");
  let done = "It was already closed.";
  try {
    const r = await pd.closeAllowance(Keypair.fromSecret(secret), BigInt(id));
    done = `${formatUsdc(r.value)} USDC went back to the owner: ${txUrl(pd.net, r.hash)}`;
  } catch (e) {
    // A close that landed but wasn't confirmed in time.
    if (!(e instanceof PostdatedError && e.errorName === "Closed")) throw e;
  }
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agent, POSTDATED_ALLOWANCE_ID: "" });
  console.log(`Allowance ${id} is closed. ${done}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "open") await open(args);
  else if (command === "close") await close();
  else throw new Error("say open or close");
} catch (e) {
  console.error(e instanceof Error ? e.message.split("\n")[0] : "failed");
  process.exit(1);
}
