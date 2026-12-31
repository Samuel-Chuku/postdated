// The MCP server over stdio. stdout belongs to the protocol, so anything for people goes to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { Keypair } from "@postdated/sdk";
import { AGENT_ENV, SITE, client, readEnv } from "./config.ts";
import { follow } from "./follow.ts";
import { createServer } from "./server.ts";

const file = readEnv(AGENT_ENV);
// Set but empty means "no key", even when agent.env has one.
const secret = process.env.POSTDATED_AGENT_SECRET ?? file.POSTDATED_AGENT_SECRET;
const id = process.env.POSTDATED_ALLOWANCE_ID ?? (process.env.POSTDATED_AGENT_SECRET === undefined ? file.POSTDATED_ALLOWANCE_ID : undefined);
/** Set when a wallet on the site is the owner. */
const owner = process.env.POSTDATED_OWNER ?? (process.env.POSTDATED_AGENT_SECRET === undefined ? file.POSTDATED_OWNER : undefined);

function stop(why: string): never {
  console.error(`postdated: ${why}`);
  process.exit(1);
}

let agent: Keypair | undefined;
try {
  agent = secret ? Keypair.fromSecret(secret) : undefined;
} catch {
  stop("POSTDATED_AGENT_SECRET isn't a Stellar secret key");
}
if (id && !/^\d{1,19}$/.test(id)) stop("POSTDATED_ALLOWANCE_ID must be a whole number");

const pd = client();
const fixed = id ? BigInt(id) : undefined;
const allowance = agent && owner ? follow(pd, agent.publicKey(), owner, fixed) : fixed;
await createServer({ pd, site: SITE, agent, allowance }).connect(new StdioServerTransport());
console.error(`postdated: ready on testnet, ${agent ? `as ${agent.publicKey()}` : "read-only, no key"}`);
