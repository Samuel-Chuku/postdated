// Services config from the environment. Keys come from container env; nothing here is ever logged.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { Keypair, networkFrom, type Deployments, type Network } from "@postdated/sdk";

/** The live site to watch, as visitors reach it. */
export interface WatchConfig {
  site: string;
  /** The public address of these services. */
  services: string;
  /** A Discord webhook. A secret: never logged or served. */
  webhook?: string;
}

export interface Config {
  net: Network;
  port: number;
  /** Origins allowed to call the demo admin API from a browser. "*" in development. */
  allowedOrigins: string[];
  /** Read the client IP from X-Forwarded-For (behind a reverse proxy). */
  trustProxy: boolean;
  guardian?: Keypair;
  demoAdmin?: Keypair;
  house?: Keypair;
  watch?: WatchConfig;
}

/**
 * A key from `<NAME>_SECRET`, or in development from a stellar CLI identity named in `<NAME>_IDENTITY`.
 * The CLI's output goes straight into the keypair and is never printed.
 */
function keyFrom(secret: string | undefined, identity: string | undefined, what: string): Keypair | undefined {
  try {
    if (secret) return Keypair.fromSecret(secret.trim());
    if (identity) return Keypair.fromSecret(execFileSync("stellar", ["keys", "show", identity], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim());
  } catch {
    throw new Error(`${what} key could not be loaded (check the ${what.toUpperCase()}_SECRET or _IDENTITY setting)`);
  }
  return undefined;
}

/** On only where TRY_URL is set, so a development run never sends an alert. */
function watchFrom(env: NodeJS.ProcessEnv): WatchConfig | undefined {
  if (!env.TRY_URL) return undefined;
  if (!env.SERVICES_URL) throw new Error("TRY_URL needs SERVICES_URL, the public address of these services");
  return { site: new URL(env.TRY_URL).origin, services: new URL(env.SERVICES_URL).origin, webhook: env.DISCORD_ALERT_WEBHOOK?.trim() || undefined };
}

export function loadConfig(env = process.env): Config {
  const path = env.DEPLOYMENTS_FILE || new URL("../../../deployments/testnet.json", import.meta.url).pathname;
  const dep = JSON.parse(readFileSync(path, "utf8")) as Deployments;
  if (env.RPC_URL) dep.rpc = env.RPC_URL;
  return {
    net: networkFrom(dep),
    port: Number(env.PORT || 8787),
    allowedOrigins: (env.ALLOWED_ORIGINS || "*").split(",").map((s) => s.trim()).filter(Boolean),
    trustProxy: env.TRUST_PROXY === "1",
    guardian: keyFrom(env.GUARDIAN_SECRET, env.GUARDIAN_IDENTITY, "guardian"),
    demoAdmin: keyFrom(env.DEMO_ADMIN_SECRET, env.DEMO_ADMIN_IDENTITY, "demo_admin"),
    house: keyFrom(env.HOUSE_SECRET, env.HOUSE_IDENTITY, "house"),
    watch: watchFrom(env),
  };
}
