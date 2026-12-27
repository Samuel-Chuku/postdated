// pnpm --filter @postdated/e2e test:testnet: the whole life of a cheque on testnet, with fresh accounts.
// Accounts from Friendbot and the tap, write, the payer's cancel refused, Cash now, settle on the due date,
// the saver withdraws. Checks each step's outcome on chain and writes docs/demo-trace.json, the evidence
// for the README's "whole life on testnet" proof. Needs no secret.
import { readFileSync, writeFileSync } from "node:fs";
import { DemoAccounts, Postdated, Status, networkFrom, newDemoSecrets, type Deployments } from "@postdated/sdk";

const root = new URL("../../../", import.meta.url).pathname;
const dep = JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")) as Deployments & { contracts: Record<string, { wasm_hash?: string }> };
const pd = new Postdated(networkFrom(dep));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DAYS = 7;
const AMOUNT = 250n * 10_000_000n;

interface Step {
  step: string;
  tx?: string;
  ledger?: number;
  note: string;
}
const steps: Step[] = [];
async function record(step: string, tx: string | undefined, note: string) {
  let ledger: number | undefined;
  for (let i = 0; tx && i < 10 && ledger === undefined; i++) {
    const t = await pd.server.getTransaction(tx);
    if (t.status === "SUCCESS") ledger = t.ledger;
    else await sleep(1000);
  }
  steps.push({ step, tx: tx || undefined, ledger, note });
  console.log(`${step.padEnd(14)} ${tx ? tx.slice(0, 12) : "-".padEnd(12)} ${note}`);
}
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(`expected ${what}`);
}

const demo = new DemoAccounts(pd, newDemoSecrets());
const [payer, receiver, saver] = [demo.address("payer"), demo.address("receiver"), demo.address("saver")];

// 1. Accounts: Friendbot, trustlines, test USDC from the tap.
const setup = await demo.setup((e) => {
  if (e.state === "failed") throw e.error ?? new Error(`setup ${e.step} failed`);
});
await record("fund", setup.fund?.hash, "Friendbot funds the payer");
await record("open", setup.open?.hash, "payer opens the receiver and saver, with USDC trustlines");
await record("claim-payer", setup["claim-payer"]?.hash, `payer takes ${setup["claim-payer"]?.amount} units from the tap`);
await record("claim-saver", setup["claim-saver"]?.hash, `saver takes ${setup["claim-saver"]?.amount} units from the tap`);

// 2. Write: the amount leaves the payer and is locked in the cheque contract.
const before = await pd.usdcBalance(payer);
const w = await pd.write(demo.keys.payer, { to: receiver, amount: AMOUNT, due: await pd.dueIn(DAYS), memo: "e2e: whole life on testnet" });
const id = w.value;
expect((await pd.usdcBalance(payer)) === before - AMOUNT, "the payer's balance to drop by the amount");
expect((await pd.getCheque(id)).status === Status.Open, "the cheque to be open");
await record("write", w.hash, `cheque ${id}: ${AMOUNT} units locked, due in ${DAYS} demo days`);

// 3. The payer tries to cancel: refused, and the cheque stays open.
const refusal = await pd.releaseRefusal(demo.keys.payer, id);
expect(refusal?.errorName === "NotHolder", `the payer's cancel to be refused with NotHolder, got ${refusal?.errorName}`);
expect((await pd.getCheque(id)).status === Status.Open, "the cheque to stay open after the refused cancel");
await record("cancel", undefined, `payer's release refused in simulation: ${refusal!.errorName}; nothing was sent`);

// 4. Cash now: the saver funds the pool, the receiver sells the cheque at the quote.
const quote = await pd.quote(id);
const cash = await demo.cashNow(id, (e) => {
  if (e.state === "failed") throw e.error ?? new Error(`cash ${e.step} failed`);
});
await record("deposit", cash.deposit?.hash, `saver deposits ${cash.deposit?.amount} units`);
expect((await pd.usdcBalance(receiver)) >= quote.price, "the receiver to be paid at least the quote");
expect((await pd.getCheque(id)).holder === pd.net.contracts.pool, "the pool to hold the cheque");
await record("cash-now", cash.cash?.hash, `receiver paid ${cash.cash?.amount} units for a ${quote.face} face cheque (fee ${quote.fee})`);

// 5. The due date: settle pays the face to the pool, exactly once.
const c = await pd.getCheque(id);
for (let now = await pd.chainTime(); now < Number(c.due); now = await pd.chainTime()) await sleep(Math.min(10_000, (Number(c.due) - now + 2) * 1000));
const settled = await demo.settle(id, (e) => {
  if (e.state === "failed") throw e.error ?? new Error("settle failed");
});
expect((await pd.getCheque(id)).status === Status.Settled, "the cheque to be settled");
await record("settle", settled.hash, `face ${settled.amount} units paid to the ${settled.holder}${settled.hash ? "" : " (already settled by a sweep)"}`);

// 6. The saver withdraws everything: at least what it put in.
const out = await demo.withdrawAll((e) => {
  if (e.state === "failed") throw e.error ?? new Error("withdraw failed");
});
const put = BigInt(cash.deposit?.amount ?? "0");
expect(BigInt(out.amount ?? "0") + 2n >= put, `the saver to get back at least its ${put} units`);
await record("withdraw", out.hash, `saver withdraws ${out.amount} units for ${put} deposited`);

const trace = {
  generated_at: new Date().toISOString(),
  network: dep.network,
  day_seconds: dep.day_seconds,
  contracts: Object.fromEntries(Object.entries(dep.contracts).map(([k, v]) => [k, (v as { id: string }).id])),
  wasm: Object.fromEntries(Object.entries(dep.contracts).map(([k, v]) => [k, v.wasm_hash])),
  accounts: { payer, receiver, saver },
  cheque: id.toString(),
  steps,
};
writeFileSync(`${root}docs/demo-trace.json`, JSON.stringify(trace, null, 2) + "\n");
console.log(`wrote docs/demo-trace.json (${steps.length} steps)`);
