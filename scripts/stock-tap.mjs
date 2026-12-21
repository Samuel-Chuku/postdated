// Stocks the tap with Circle testnet USDC, with no faucet and no human:
//   node scripts/stock-tap.mjs [amount]       (default 20000 USDC; `just stock-tap 20000`)
//
// Each round funds a throwaway account with Friendbot (10,000 XLM), swaps 9,990 XLM into USDC on the
// testnet DEX with a strict-send path payment straight to the house account, then the house sends
// `amount` to the tap contract. The testnet XLM/USDC pool is deep (tens of millions of USDC), so one
// round gives roughly 21,000 USDC. At most 5 rounds per run.
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { balance, horizon, identity, log, NETWORK, stellar } from "./lib/stellar.mjs";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const reg = JSON.parse(readFileSync(join(root, "deployments", `${NETWORK}.json`), "utf8"));
const asset = reg.usdc.asset;
const usdc = reg.usdc.contract;
const tap = reg.contracts.tap.id;
if (!usdc || !tap) throw new Error("deploy first: no USDC or tap id in the registry");

const amount = Number(process.argv[2] ?? 20_000);
if (!(amount > 0 && amount <= 100_000)) throw new Error("amount must be between 0 and 100,000 USDC");
const stroops = (usd) => BigInt(Math.round(usd * 1e7)).toString();
const net = ["--network", NETWORK];
const SEND_XLM = 9_990;
const MAX_ROUNDS = 5;

const house = identity("postdated-house");
if ((await balance(house, asset)) === null) {
  const { tx } = stellar(["tx", "new", "change-trust", "--source-account", "postdated-house", "--line", asset, ...net]);
  log(`house USDC trustline${tx ? ` (tx ${tx})` : ""}`);
}

for (let round = 1; (await balance(house, asset)) < amount; round++) {
  if (round > MAX_ROUNDS) throw new Error(`still short after ${MAX_ROUNDS} swaps`);
  stellar(["keys", "generate", "postdated-feeder", ...net, "--fund", "--overwrite"]);
  const quote = await horizon(
    `/paths/strict-send?source_asset_type=native&source_amount=${SEND_XLM}&destination_assets=${encodeURIComponent(asset)}`,
  );
  const best = quote._embedded.records.sort((a, b) => Number(b.destination_amount) - Number(a.destination_amount))[0];
  if (!best) throw new Error("no XLM to USDC path on the DEX");
  const path = best.path.map((p) => (p.asset_type === "native" ? "native" : `${p.asset_code}:${p.asset_issuer}`));
  const { tx } = stellar([
    "tx", "new", "path-payment-strict-send", "--source-account", "postdated-feeder", ...net,
    "--send-asset", "native", "--send-amount", stroops(SEND_XLM),
    "--destination", house, "--dest-asset", asset,
    "--dest-min", stroops(Number(best.destination_amount) * 0.97),
    ...(path.length ? ["--path", path.join(",")] : []),
  ]);
  log(`round ${round}: ${SEND_XLM} XLM -> ~${Number(best.destination_amount).toFixed(2)} USDC to the house${tx ? ` (tx ${tx})` : ""}`);
}
stellar(["keys", "rm", "postdated-feeder", "--force"]);

const { tx } = stellar([
  "contract", "invoke", "--id", usdc, "--source-account", "postdated-house", ...net, "--",
  "transfer", "--from", house, "--to", tap, "--amount", stroops(amount),
]);
log(`house -> tap ${amount} USDC${tx ? ` (tx ${tx})` : ""}`);
const tapBal = stellar(["contract", "invoke", "--id", usdc, "--source-account", "postdated-house", ...net, "--send=no", "--", "balance", "--id", tap]).out;
log(`tap stash: ${(Number(JSON.parse(tapBal)) / 1e7).toFixed(2)} USDC`);
