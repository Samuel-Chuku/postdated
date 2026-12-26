// just demo-guardian: put the testnet venue on ice through the running services and check that the
// guardian pulls the pool's cash out within one ledger. With --record, writes the unpark tx to proofs.json.
// Needs the services running (SERVICES_URL, default http://localhost:8787) with the guardian and demo admin on.
import { readFileSync, writeFileSync } from "node:fs";
import { Postdated, networkFrom, venueActive, type Deployments } from "@postdated/sdk";

const root = new URL("../../../", import.meta.url).pathname;
const services = process.env.SERVICES_URL || "http://localhost:8787";
const pd = new Postdated(networkFrom(JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")) as Deployments));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post(status: "ice" | "active") {
  const r = await fetch(`${services}/api/demo/venue-status`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }), signal: AbortSignal.timeout(45_000) });
  const body = (await r.json()) as { tx?: string; error?: string; retryAfter?: number };
  if (r.status === 429) {
    await sleep((body.retryAfter ?? 30) * 1000 + 500);
    return post(status);
  }
  if (!r.ok) throw new Error(`venue-status ${status}: ${r.status} ${body.error ?? ""}`);
  return body;
}

async function ledgerOf(hash: string): Promise<number> {
  for (let i = 0; i < 10; i++) {
    const t = await pd.server.getTransaction(hash);
    if (t.status === "SUCCESS") return t.ledger;
    await sleep(1000);
  }
  throw new Error(`tx ${hash.slice(0, 8)} not found`);
}

// 1. Start from an active venue with cash parked, so there is something to pull out.
if (!venueActive(await pd.venueStatus())) await post("active");
for (let i = 0; i < 30 && BigInt((await pd.poolState()).venue_value) === 0n; i++) await sleep(2000);
const parked = BigInt((await pd.poolState()).venue_value);
if (parked === 0n) throw new Error("the guardian parked nothing within 60 s; is it running?");
console.log(`parked before: ${parked}`);

// 2. On ice, then wait for the guardian's unpark.
const ice = await post("ice");
const iceLedger = await ledgerOf(ice.tx!);
console.log(`on ice in ledger ${iceLedger} (tx ${ice.tx})`);
let unpark: { tx: string; ledger: number; amount: bigint } | undefined;
for (let i = 0; i < 20 && !unpark; i++) {
  await sleep(2000);
  unpark = (await pd.venueMoves({ limit: 5, sinceLedgers: 60 })).find((m) => m.kind === "unpark" && m.byGuardian && m.ledger >= iceLedger);
}
if (!unpark) throw new Error("the guardian didn't unpark within 40 s");
const gap = unpark.ledger - iceLedger;
console.log(`guardian unparked ${unpark.amount} in ledger ${unpark.ledger} (tx ${unpark.tx}), ${gap} ledger(s) later`);
const left = BigInt((await pd.poolState()).venue_value);
const refusal = await pd.parkRefusal(await pd.poolGuardian(), 1_000_0000000n);
console.log(`left in the venue: ${left} · a park now: ${refusal?.errorName ?? "allowed"}`);

// 3. Put it back so the try page starts from an active venue.
await post("active");

const ok = gap <= 1 && left === 0n && refusal?.errorName === "VenueNotActive";
if (ok && process.argv.includes("--record")) {
  const path = `${root}proofs.json`;
  const proofs = JSON.parse(readFileSync(path, "utf8"));
  const claim = proofs.claims.find((c: { id: string }) => c.id === "guardian-exits");
  claim.evidence = { tx: unpark.tx };
  writeFileSync(path, JSON.stringify(proofs, null, 2) + "\n");
  console.log("recorded the unpark tx in proofs.json; run node scripts/gen.mjs");
}
if (!ok) {
  console.error(`FAILED: gap ${gap} ledger(s), left ${left}, park ${refusal?.errorName ?? "allowed"}`);
  process.exit(1);
}
