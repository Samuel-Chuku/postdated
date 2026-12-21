// Shared helpers for the deploy and tap scripts: run the stellar CLI, manage named identities,
// read Horizon. Secrets stay in the CLI's keystore; nothing here prints a secret key, and errors
// are cut to one line so an RPC URL with a key in it never reaches the log.
import { spawnSync } from "node:child_process";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

// Some networks have a dead IPv6 route; give IPv4 time to win the connection race.
setDefaultAutoSelectFamilyAttemptTimeout(2_000);

export const NETWORK = process.env.STELLAR_NETWORK_NAME || "testnet";
export const HORIZON = process.env.HORIZON_URL || "https://horizon-testnet.stellar.org";
const CLI_TIMEOUT_MS = 120_000;
const HTTP_TIMEOUT_MS = 10_000;

export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

/**
 * Runs the stellar CLI. Returns { out, tx }: stdout, and the transaction hash the CLI reports on
 * stderr when the call sent one. Throws a one-line error on failure.
 */
export function stellar(args) {
  const r = spawnSync("stellar", args, {
    env: { ...process.env, STELLAR_NO_UPDATE_CHECK: "1" },
    timeout: CLI_TIMEOUT_MS,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) {
    const why =
      (r.stderr || "")
        .split("\n")
        .map((l) => l.trim())
        .find((l) => /error|❌/i.test(l)) ?? (r.error ? r.error.code : `exit ${r.status}`);
    throw new Error(`stellar ${args.slice(0, 3).join(" ")}: ${String(why).slice(0, 300)}`);
  }
  // Soroban calls end with an explorer link; classic ones only report the hash they signed.
  const err = r.stderr || "";
  const tx =
    [...err.matchAll(/\/tx\/([0-9a-f]{64})/g)].pop()?.[1] ??
    [...err.matchAll(/Signing transaction: ([0-9a-f]{64})/g)].pop()?.[1] ??
    null;
  return { out: r.stdout.trim(), tx };
}

/** The public key of a named identity, creating it and funding it with Friendbot if missing. */
export function identity(name) {
  try {
    return stellar(["keys", "address", name]).out;
  } catch {
    log(`creating identity ${name}, funded by Friendbot`);
    stellar(["keys", "generate", name, "--network", NETWORK, "--fund"]);
    return stellar(["keys", "address", name]).out;
  }
}

export async function horizon(path) {
  const r = await fetch(`${HORIZON}${path}`, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`horizon ${path.split("?")[0]} ${r.status}`);
  return r.json();
}

export async function friendbot(address) {
  const r = await fetch(`https://friendbot.stellar.org?addr=${address}`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
  return (await r.json()).hash;
}

/** An account's balance of `code:issuer` (or "native"), or null with no trustline / no account. */
export async function balance(address, asset) {
  let a;
  try {
    a = await horizon(`/accounts/${address}`);
  } catch {
    return null;
  }
  const [code, issuer] = asset.split(":");
  const b = a.balances.find((x) => (asset === "native" ? x.asset_type === "native" : x.asset_code === code && x.asset_issuer === issuer));
  return b ? Number(b.balance) : null;
}
