// Deploys or redeploys the Postdated contracts and rewrites deployments/<network>.json.
//   node scripts/deploy.mjs testnet          (what `just deploy testnet` runs)
//
// Idempotent: a contract is left alone when its recorded id is live on chain with the wasm we just
// built and the same constructor arguments. Otherwise it is deployed fresh, and so is everything that
// points at it (the pool fixes its cheque contract and venue at construction). Rerun after a
// testnet reset and everything is redeployed.
//
// Keys are stellar CLI identities (postdated-admin, postdated-guardian, postdated-treasury), created
// and funded by Friendbot on first run. The CLI keeps the secrets; this script never prints them.
//
// Environment (all optional):
//   VENUE_ID       a Blend v2 pool to park in. Unset: keep the recorded Blend pool while it is live on
//                  chain, otherwise deploy mock_venue, labelled "mock".
//   TAP_GRANT      USDC per claim (default 2500)
//   TAP_DAILY_CAP  USDC per UTC day across all claims (default 25000)
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { balance, identity, log, stellar } from "./lib/stellar.mjs";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const network = process.argv[2] || "testnet";
const regPath = join(root, "deployments", `${network}.json`);
const reg = JSON.parse(readFileSync(regPath, "utf8"));
const wasmDir = join(root, "target", "wasm32v1-none", "release");
const U = 10_000_000n;
const usdcUnits = (v, d) => (BigInt(Math.round(Number(v ?? d))) * U).toString();

const net = ["--network", network];
const admin = identity("postdated-admin");
const guardian = identity("postdated-guardian");
const treasury = identity("postdated-treasury");
log(`admin ${admin}, guardian ${guardian}, treasury ${treasury}`);

// ---------- USDC ----------
const usdc = stellar(["contract", "id", "asset", "--asset", reg.usdc.asset, ...net]).out;
try {
  stellar(["contract", "invoke", "--id", usdc, "--source-account", "postdated-admin", ...net, "--send=no", "--", "decimals"]);
} catch {
  log("USDC asset contract not deployed yet; deploying it");
  stellar(["contract", "asset", "deploy", "--asset", reg.usdc.asset, "--source-account", "postdated-admin", ...net]);
}
reg.usdc.contract = usdc;
// The pool pays the Cash now fee to the treasury, so it needs a USDC trustline or every cash_now fails.
if ((await balance(treasury, reg.usdc.asset)) === null) {
  const { tx } = stellar(["tx", "new", "change-trust", "--source-account", "postdated-treasury", "--line", reg.usdc.asset, ...net]);
  log(`treasury USDC trustline${tx ? ` (tx ${tx})` : ""}`);
}

// ---------- build ----------
log("building contracts");
stellar(["contract", "build"]);
const wasm = (name) => join(wasmDir, `postdated_${name}.wasm`);
const sha = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const tmp = mkdtempSync(join(tmpdir(), "postdated-deploy-"));
/** The hash of the wasm `id` runs on chain, or null when it isn't there. */
function chainHash(id) {
  if (!id) return null;
  const out = join(tmp, `${id}.wasm`);
  try {
    stellar(["contract", "fetch", "--id", id, ...net, "--out-file", out]);
    return sha(out);
  } catch {
    return null;
  }
}
/** True when `id` exists on chain and runs exactly the wasm with `hash`. */
const live = (id, hash) => chainHash(id) === hash;

let changed = false;
/**
 * Deploys `key` unless its recorded deployment is live with the same wasm and arguments. The
 * arguments include the ids a contract stores, so redeploying a dependency redeploys it too.
 */
function ensure(key, crate, args, extra = {}) {
  const entry = reg.contracts[key] ?? {};
  const hash = sha(wasm(crate));
  const argsKey = JSON.stringify(args);
  if (entry.args === argsKey && live(entry.id, hash)) {
    log(`${key}: up to date ${entry.id}`);
    return entry.id;
  }
  log(`${key}: deploying`);
  const { out, tx } = stellar([
    "contract", "deploy", "--wasm", wasm(crate), "--source-account", "postdated-admin", ...net, "--",
    ...Object.entries(args).flatMap(([k, v]) => [`--${k}`, typeof v === "object" ? JSON.stringify(v) : String(v)]),
  ]);
  const id = out.split("\n").pop().trim();
  if (!/^C[A-Z2-7]{55}$/.test(id)) throw new Error(`${key}: unexpected deploy output`);
  reg.contracts[key] = { ...entry, ...extra, id, wasm_hash: hash, deploy_tx: tx ?? "", args: argsKey };
  changed = true;
  log(`${key}: ${id}${tx ? ` (tx ${tx})` : ""}`);
  return id;
}

const day = reg.day_seconds;

// ---------- contracts, in dependency order ----------
const cheque = ensure("cheque", "cheque", { asset: usdc, day_seconds: day, min_lead_days: 1, max_term_days: 180 }, { day_seconds: day });

let venue = process.env.VENUE_ID || (reg.contracts.venue.kind === "blend" ? reg.contracts.venue.id : "");
const venueHash = chainHash(venue);
if (process.env.VENUE_ID && !venueHash) throw new Error(`VENUE_ID ${venue} is not on ${network}`);
if (venueHash) {
  const entry = reg.contracts.venue;
  if (entry.id !== venue || entry.wasm_hash !== venueHash) {
    reg.contracts.venue = { kind: "blend", id: venue, wasm_hash: venueHash, deploy_tx: "" };
    changed = true;
  }
  log(`venue: Blend pool ${venue}`);
} else {
  venue = ensure("venue", "mock_venue", { admin, asset: usdc }, { kind: "mock" });
}

const pool = ensure(
  "pool",
  "pool",
  {
    admin,
    init: {
      asset: usdc,
      cheque,
      venue,
      treasury,
      guardian,
      day_seconds: day,
      rate_bps: 700,
      fee_bps: 1000,
      min_lead_days: 1,
      max_cheque: (10_000n * U).toString(),
      max_venue_bps: 5000,
    },
  },
  { day_seconds: day },
);

const tap = ensure("tap", "tap", {
  admin,
  asset: usdc,
  grant: usdcUnits(process.env.TAP_GRANT, 2_500),
  daily_cap: usdcUnits(process.env.TAP_DAILY_CAP, 25_000),
});

const batch = ensure("batch", "batch", { cheque });
// How long a service has to collect once its payer wants out, in real seconds. Short on testnet so it can be watched.
const tab = ensure("tab", "tab", { asset: usdc, notice: network === "testnet" ? 120 : 86_400 });
const allowance = ensure("allowance", "allowance", { cheque, tabs: tab });

rmSync(tmp, { recursive: true, force: true });
if (changed) {
  reg.updated = new Date().toISOString().slice(0, 19) + "Z";
  writeFileSync(regPath, JSON.stringify(reg, null, 2) + "\n");
  log(`wrote ${regPath.slice(root.length + 1)}`);
} else {
  log("nothing to deploy");
}
log(`cheque ${cheque}\n         pool   ${pool}\n         tap    ${tap}\n         batch  ${batch}\n         tab    ${tab}\n         allowance ${allowance}\n         venue  ${venue}`);
