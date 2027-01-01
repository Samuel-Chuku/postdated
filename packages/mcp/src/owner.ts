// The owner's commands, on testnet. With your own wallet as the owner:
//   pnpm --filter @postdated/mcp agent:connect   [--name research]   makes the agent's key here and prints a link: you set the limits there
// Or with an owner key kept on this computer:
//   pnpm --filter @postdated/mcp agent:open    [--deposit 1000] [--per-cheque 100] [--per-day 250] [--days 30]
//   pnpm --filter @postdated/mcp agent:limits  the same options: only what you name changes
//   pnpm --filter @postdated/mcp agent:requests  shows the cheques and tabs the agent asked for, and approves or declines them
//   pnpm --filter @postdated/mcp agent:close
// With no options, open and limits ask. open makes a key for the owner and one for the agent, funds the owner with
// test USDC, and opens the allowance. An allowance's limits are fixed on chain, so limits closes it and opens another.
// Safe to run again: each carries on where it stopped.
import { basename } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { Keypair, PostdatedError, formatUsdc, isWaiting, setUpWallet, txUrl, usdc } from "@postdated/sdk";
import { cleanMemo } from "@postdated/sdk/request";
import { AGENT_ENV, OWNER_ENV, SERVER, SITE, agentEnv, client, readEnv, writeEnv } from "./config.ts";
import { DAY, askLimits, describe, fromOptions, load, same, save, type Limits, type Most, type Options } from "./limits.ts";

const pd = client();
const RUN = "pnpm --filter @postdated/mcp";
const START = { deposit: usdc(1000), perCheque: usdc(100), perDay: usdc(250), days: 30 };

const optionsFrom = (args: string[]): Options =>
  parseArgs({ args, options: { deposit: { type: "string" }, "per-cheque": { type: "string" }, "per-day": { type: "string" }, days: { type: "string" } } }).values;

const canAsk = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);

async function asked(start: Limits, most: Most, now: number): Promise<Limits> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let done = false;
  // Ctrl+C or Ctrl+D while a question waits.
  rl.on("close", () => {
    if (done) return;
    console.log("\nStopped. Nothing was changed.");
    process.exit(130);
  });
  console.log("Press Enter to keep the value in brackets.\n");
  const limits = await askLimits((q) => rl.question(q), console.log, start, most, now);
  done = true;
  rl.close();
  console.log("");
  return limits;
}

/** The contract's limits, and no more than the owner has to put in. */
async function most(funds: bigint): Promise<Most> {
  const l = await pd.allowanceLimits();
  const balance = BigInt(l.max_balance);
  return { deposit: funds < balance ? funds : balance, perCheque: BigInt(l.max_per_cheque), perDay: BigInt(l.max_per_day), days: Number(l.max_days) };
}

/** What the owner has, or will have once the tap has paid its one grant. */
async function ownerFunds(address: string): Promise<bigint> {
  if (!(await pd.accountExists(address))) return pd.tapGrant();
  const has = await pd.usdcBalance(address);
  if (has > 0n) return has;
  if (await pd.hasClaimed(address)) throw new Error(`the owner's account has no test USDC left. Send it some: ${address}`);
  return pd.tapGrant();
}

const openWith = (owner: Keypair, agent: Keypair, l: Limits) =>
  pd.openAllowance(owner, { agent: agent.publicKey(), perCheque: l.perCheque, perDay: l.perDay, expires: l.expires, amount: l.deposit });

async function open(args: string[]) {
  const options = optionsFrom(args);
  const known = readEnv(AGENT_ENV);
  if (known.POSTDATED_OWNER) return console.log(byWallet(known));
  if (known.POSTDATED_ALLOWANCE_ID)
    return console.log(`Your agent already has allowance ${known.POSTDATED_ALLOWANCE_ID}. Change its limits with: ${RUN} agent:limits\nOr stop it with: ${RUN} agent:close`);

  const ownerSecret = readEnv(OWNER_ENV).POSTDATED_OWNER_SECRET || Keypair.random().secret();
  const agentSecret = known.POSTDATED_AGENT_SECRET || Keypair.random().secret();
  const [owner, agent] = [Keypair.fromSecret(ownerSecret), Keypair.fromSecret(agentSecret)];
  const [now, max] = await Promise.all([pd.chainTime(), ownerFunds(owner.publicKey()).then(most)]);
  const start: Limits = { ...START, expires: BigInt(now + START.days * DAY) };
  const limits = Object.keys(options).length || !canAsk() ? fromOptions(options, start, max, now) : await asked(start, max, now);

  // Saved before any money moves, so a failure halfway never loses a key.
  writeEnv(OWNER_ENV, { POSTDATED_OWNER_SECRET: ownerSecret });
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: "" });
  console.log("Setting up two testnet accounts, the owner's and the agent's. About 30 seconds.");
  await Promise.all([setUpWallet(pd, owner, () => undefined), openAgent(agent)]);
  const r = await openWith(owner, agent, limits);
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: String(r.value) });

  console.log(`
Allowance ${r.value} is open: ${describe(limits, now)}.
  owner  ${owner.publicKey()}
  agent  ${agent.publicKey()}
  tx     ${txUrl(pd.net, r.hash)}

${add()}

Change the limits any time with: ${RUN} agent:limits
Answer what it asks for with:    ${RUN} agent:requests

The keys are in packages/mcp/agent.env and packages/mcp/owner.env, which git ignores. An assistant that can read
your files can read both, so this layout is for testnet.`);
}

/** XLM for fees and a USDC trustline, so it can be paid too. It takes nothing from the tap. */
async function openAgent(agent: Keypair) {
  if (!(await pd.accountExists(agent.publicKey()))) await pd.friendbot(agent.publicKey());
  if (!(await pd.canReceiveUsdc(agent.publicKey()))) await pd.trustUsdc(agent);
}

const pageFor = (agent: Keypair) => `${SITE}/agent#agent=${agent.publicKey()}`;
const byWallet = (known: Record<string, string>) =>
  `Your wallet owns this agent's allowance, so only it can change or stop it. Open: ${pageFor(Keypair.fromSecret(known.POSTDATED_AGENT_SECRET!))}`;

const add = (name?: string) => `Add it to Claude Code:
  claude mcp add postdated${name ? `-${name} --env POSTDATED_AGENT=${name}` : ""} -- node ${SERVER}`;

/** How long to wait for the owner to approve in their wallet, and how often to look. */
const WAIT_MS = 15 * 60_000;
const LOOK_MS = 4_000;

/** The owner is a wallet on the site. Only the agent's key is made here, and the chain says when the wallet has approved. */
async function connect(args: string[]) {
  const { name } = parseArgs({ args, options: { name: { type: "string" } } }).values;
  const file = agentEnv(name);
  const known = readEnv(file);
  if (known.POSTDATED_ALLOWANCE_ID && !known.POSTDATED_OWNER)
    return console.log(`Your agent uses allowance ${known.POSTDATED_ALLOWANCE_ID}, owned by the key in packages/mcp/owner.env. Stop that one first, then run this again: ${RUN} agent:close`);
  const secret = known.POSTDATED_AGENT_SECRET || Keypair.random().secret();
  const agent = Keypair.fromSecret(secret);
  const me = agent.publicKey();
  if (known.POSTDATED_OWNER && (await pd.findAllowances({ agent: me, owner: known.POSTDATED_OWNER })).some((a) => !a.closed))
    return console.log(`Your agent is connected already.\n${byWallet(known)}\n\nFor one more agent, give it a name: ${RUN} agent:connect --name research`);

  writeEnv(file, { POSTDATED_AGENT_SECRET: secret });
  console.log("Setting up the agent's testnet account. About 15 seconds.");
  await openAgent(agent);
  console.log(`
Open this in the browser that has your wallet, choose the limits and approve:
  ${pageFor(agent)}

Waiting for your approval. You can also stop here and run this again later.`);
  for (const end = Date.now() + WAIT_MS; Date.now() < end; await new Promise((r) => setTimeout(r, LOOK_MS))) {
    // A slow answer from testnet only means looking again.
    const open = (await pd.findAllowances({ agent: me }).catch(() => [])).find((a) => !a.closed);
    if (!open) continue;
    writeEnv(file, { POSTDATED_AGENT_SECRET: secret, POSTDATED_OWNER: open.owner, POSTDATED_ALLOWANCE_ID: String(open.id) });
    const l: Limits = { deposit: BigInt(open.balance), perCheque: BigInt(open.per_cheque), perDay: BigInt(open.per_day), expires: BigInt(open.expires) };
    return console.log(`
Allowance ${open.id} is open: ${describe(l, await pd.chainTime())}.
  owner  ${open.owner}  (check that this is your wallet)
  agent  ${me}

${add(name)}

Change the limits or stop the agent any time on the same page. Your assistant follows by itself.
The agent's key is in packages/mcp/${basename(file)}, which git ignores. Your wallet's key never left your wallet.`);
  }
  throw new Error(`no approval yet. Carry on with: ${RUN} agent:connect${name ? ` --name ${name}` : ""}`);
}

/** Closes it and says what came back, or undefined when it was closed before. */
async function closed(owner: Keypair, id: string) {
  try {
    return await pd.closeAllowance(owner, BigInt(id));
  } catch (e) {
    // A close that landed but wasn't confirmed in time, or an allowance from an older contract.
    if (e instanceof PostdatedError && (e.errorName === "Closed" || e.errorName === "NotFound")) return undefined;
    throw e;
  }
}

async function limits(args: string[]) {
  const options = optionsFrom(args);
  const known = readEnv(AGENT_ENV);
  if (known.POSTDATED_OWNER) return console.log(byWallet(known));
  const { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: id } = known;
  const { POSTDATED_OWNER_SECRET: ownerSecret, POSTDATED_NEXT_LIMITS: saved } = readEnv(OWNER_ENV);
  if (!id || !agentSecret || !ownerSecret) return console.log(`There's no open allowance here. Open one with: ${RUN} agent:open`);
  const [owner, agent] = [Keypair.fromSecret(ownerSecret), Keypair.fromSecret(agentSecret)];

  const [now, old, spare] = await Promise.all([pd.chainTime(), pd.getAllowance(BigInt(id)), pd.usdcBalance(owner.publicKey())]);
  const left = BigInt(old.balance);
  // An earlier run closed the old allowance and stopped before the new one opened.
  const halfway = old.closed ? load(saved) : undefined;
  if (old.closed && !halfway) {
    writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: "" });
    return console.log(`Allowance ${id} is closed. Open a new one with: ${RUN} agent:open`);
  }
  const start: Limits = halfway ?? { deposit: left, perCheque: BigInt(old.per_cheque), perDay: BigInt(old.per_day), expires: BigInt(old.expires) };
  const max = await most(spare + left);
  const given = Object.keys(options).length > 0;
  if (!given && !halfway && !canAsk()) throw new Error("say what to change, such as --per-cheque 50");
  if (!halfway) console.log(`Allowance ${id} now: ${describe(start, now)}.`);
  const next = given || halfway ? fromOptions(options, start, max, now) : await asked(start, max, now);
  if (!halfway && same(start, next)) return console.log("Those are its limits already. Nothing was changed.");

  // Saved first, so a run that stops after closing can carry on with the same limits.
  const remember = () => writeEnv(OWNER_ENV, { POSTDATED_OWNER_SECRET: ownerSecret, POSTDATED_NEXT_LIMITS: save(next) });
  remember();
  // Closed before the new one opens, so the agent never holds two allowances at once.
  if (!old.closed) {
    const back = await closed(owner, id);
    // The agent may have written a cheque since the balance was read.
    if (back && next.deposit === left && back.value !== left && back.value > 0n) {
      next.deposit = back.value;
      remember();
    }
  }
  let opened;
  try {
    // Testnet's nodes can trail each other, so the money that came back may take a moment to show.
    for (let n = 0; n < 10 && (await pd.usdcBalance(owner.publicKey())) < next.deposit; n++) await new Promise((r) => setTimeout(r, 2_000));
    opened = await openWith(owner, agent, next);
  } catch (e) {
    const why = e instanceof Error ? e.message.split("\n")[0] : "testnet didn't answer";
    throw new Error(`allowance ${id} is closed and its money is back with the owner, but the new one didn't open: ${why}. Carry on with: ${RUN} agent:limits`);
  }
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agentSecret, POSTDATED_ALLOWANCE_ID: String(opened.value) });
  writeEnv(OWNER_ENV, { POSTDATED_OWNER_SECRET: ownerSecret });
  console.log(`Allowance ${opened.value} replaces ${id}: ${describe(next, now)}.
  tx  ${txUrl(pd.net, opened.hash)}

The 24-hour count starts again. Cheques already written stay written.
Restart your assistant's session so its tools use the new allowance.`);
}

/** The page does this for a wallet. Here the owner's key is on this computer, so the owner answers in the terminal. */
async function requests() {
  const known = readEnv(AGENT_ENV);
  if (known.POSTDATED_OWNER) return console.log(`Your wallet answers this agent's requests. Open: ${pageFor(Keypair.fromSecret(known.POSTDATED_AGENT_SECRET!))}`);
  const { POSTDATED_ALLOWANCE_ID: id } = known;
  const secret = readEnv(OWNER_ENV).POSTDATED_OWNER_SECRET;
  if (!id || !secret) return console.log("There's no open allowance here.");
  const owner = Keypair.fromSecret(secret);
  const [r, now] = await Promise.all([pd.lastRequests([BigInt(id)]).then((all) => all.get(BigInt(id))), pd.chainTime()]);
  if (!isWaiting(r, now)) return console.log("Nothing is waiting for your approval.");
  console.log(`Your agent asks for ${r.payments.length === 1 ? "1 payment" : `${r.payments.length} payments`}, ${formatUsdc(BigInt(r.total))} USDC in all:`);
  for (const [i, p] of r.payments.entries()) console.log(`  ${i + 1}. ${formatUsdc(BigInt(p.amount))} USDC ${p.tab ? "in a tab for" : "to"} ${p.to}${p.tab ? "" : `, due in ${Math.round(Number(p.term) / pd.net.daySeconds)} days`}${p.memo ? `, memo "${cleanMemo(p.memo)}"` : ""}`);
  if (!canAsk()) throw new Error("run this in a terminal to answer");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question("A cheque can't be cancelled once written. What a tab's service doesn't earn comes back. Approve all of it? Type yes or no: ")).trim().toLowerCase();
  rl.close();
  if (answer === "yes") {
    const done = await pd.approveRequest(owner, BigInt(id), r);
    console.log(`Approved: ${done.value.map((n, i) => `${r.payments[i]?.tab ? "tab" : "cheque"} ${n}`).join(", ")}. ${txUrl(pd.net, done.hash)}`);
  } else if (answer === "no") {
    await pd.declineRequest(owner, BigInt(id), r.id);
    console.log("Declined. Nothing was written.");
  } else console.log("Nothing was changed. It is still waiting.");
}

async function close() {
  const known = readEnv(AGENT_ENV);
  if (known.POSTDATED_OWNER) return console.log(byWallet(known));
  const { POSTDATED_AGENT_SECRET: agent = "", POSTDATED_ALLOWANCE_ID: id } = known;
  const secret = readEnv(OWNER_ENV).POSTDATED_OWNER_SECRET;
  if (!id || !secret) return console.log("There's no open allowance here.");
  const r = await closed(Keypair.fromSecret(secret), id);
  writeEnv(AGENT_ENV, { POSTDATED_AGENT_SECRET: agent, POSTDATED_ALLOWANCE_ID: "" });
  writeEnv(OWNER_ENV, { POSTDATED_OWNER_SECRET: secret });
  console.log(`Allowance ${id} is closed. ${r ? `${formatUsdc(r.value)} USDC went back to the owner: ${txUrl(pd.net, r.hash)}` : "It was already closed."}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "connect") await connect(args);
  else if (command === "open") await open(args);
  else if (command === "limits") await limits(args);
  else if (command === "requests") await requests();
  else if (command === "close") await close();
  else throw new Error("say connect, open, limits, requests or close");
} catch (e) {
  console.error(e instanceof Error ? e.message.split("\n")[0] : "failed");
  process.exit(1);
}
