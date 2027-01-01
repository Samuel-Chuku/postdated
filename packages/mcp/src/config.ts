// Where the agent's and its owner's keys live, and which network this is. Testnet only.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Postdated, networkFrom } from "@postdated/sdk";
import testnet from "../../../deployments/testnet.json" with { type: "json" };

/** POSTDATED_SITE points the links somewhere else, such as a page running on this computer. */
export const SITE = (process.env.POSTDATED_SITE || "https://postdated-cyan.vercel.app").replace(/\/+$/, "");
const home = join(dirname(fileURLToPath(import.meta.url)), "..");
/** What the server reads. */
export const AGENT_ENV = join(home, "agent.env");
/** The same for a named agent, so one computer can run several, each with its own key and allowance. */
export function agentEnv(name?: string): string {
  if (!name) return AGENT_ENV;
  if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(name)) throw new Error("an agent's name is up to 24 small letters, digits and dashes, such as research");
  return join(home, `agent-${name}.env`);
}
/** The last totals of this agent's tabs. No secret in it. */
export const tabsFile = (agent: string) => join(home, `tabs-${agent.slice(0, 12)}.json`);
/** The owner's key, kept apart: the server never opens it. */
export const OWNER_ENV = join(home, "owner.env");
export const SERVER = join(home, "dist", "main.mjs");

export function client(): Postdated {
  const net = networkFrom(testnet);
  if (net.name !== "testnet") throw new Error("this server is for testnet only");
  // Node gives each address 250 ms by default. Where IPv6 is down, a slower IPv4 answer then fails with "fetch failed".
  setDefaultAutoSelectFamilyAttemptTimeout(2_000);
  return new Postdated(net);
}

export function readEnv(file: string): Record<string, string> {
  if (!existsSync(file)) return {};
  return Object.fromEntries([...readFileSync(file, "utf8").matchAll(/^([A-Z_]+)=(.*)$/gm)].map((m) => [m[1]!, m[2]!.trim()]));
}

/** Only this user can read it. */
export function writeEnv(file: string, values: Record<string, string>): void {
  const text = Object.entries(values).map(([k, v]) => `${k}=${v}\n`).join("");
  writeFileSync(file, `# Testnet only. Never commit this file.\n${text}`, { mode: 0o600 });
}
