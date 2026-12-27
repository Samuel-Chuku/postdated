// pnpm --filter @postdated/e2e test:anchor: Cash now ends in a bank withdrawal, on testnet, with fresh accounts.
// The receiver cashes a cheque early, then sends 10 of that USDC to a test bank through SDF's test anchor
// (SEP-10 sign-in, SEP-24 form, one payment). The form is filled with test values through the same two calls
// its page makes. Checks the balances and writes docs/bank-trace.json. Needs no secret.
import { readFileSync, writeFileSync } from "node:fs";
import { DemoAccounts, Postdated, networkFrom, newDemoSecrets, type Deployments } from "@postdated/sdk";
import { BANK_MAX, BankWithdrawal, testAnchor, type BankProgress } from "@postdated/sdk/bank";

const root = new URL("../../../", import.meta.url).pathname;
const dep = JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")) as Deployments;
const net = networkFrom(dep);
if (!net.anchor) throw new Error("deployments: no anchor on this network");
const pd = new Postdated(net);
/** Where the form page at anchor-ref-ui-testanchor.stellar.org sends what is typed into it. */
const FORM_API = "https://anchor-reference-server-testanchor.stellar.org";
const AMOUNT = 100n * 10_000_000n;
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(`expected ${what}`);
}

const demo = new DemoAccounts(pd, newDemoSecrets());
const ada = demo.address("receiver");
await demo.setup((e) => {
  if (e.state === "failed") throw e.error ?? new Error(`setup ${e.step} failed`);
});
const w = await pd.write(demo.keys.payer, { to: ada, amount: AMOUNT, due: await pd.dueIn(30), memo: "e2e: to the bank" });
const cashed = await demo.cashNow(w.value, () => undefined);
const before = await pd.usdcBalance(ada);
expect(before > BANK_MAX && before < AMOUNT, "the holder to have been paid early, less the discount");
console.log(`cheque ${w.value} cashed early, tx ${cashed.cash?.hash.slice(0, 12)}`);

let progress: BankProgress = {};
const bank = new BankWithdrawal(pd, demo.keys.receiver, testAnchor(demo.keys.receiver, net.anchor), progress, (p) => {
  if (p.status !== progress.status) console.log(`anchor: ${p.status}`);
  progress = p;
});
const form = new URL(await bank.open());
const post = async (path: string, bearer: string | null, body?: object) => {
  const r = await fetch(FORM_API + path, {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`the anchor's form answered ${r.status}`);
  return r.json().catch(() => ({})) as Promise<{ sessionId?: string }>;
};
const { sessionId } = await post("/start", form.searchParams.get("token"));
await post("/submit", sessionId ?? "", { amount: "10", name: "Test", surname: "Holder", email: "test@example.com", bank: "Test Bank", account: "000123456" });

const end = await bank.finish();
expect(end.completed === true, "the anchor to complete");
expect((await pd.usdcBalance(ada)) === before - BigInt(end.pay!.amount), "the holder's balance to drop by exactly one payment");

writeFileSync(
  `${root}docs/bank-trace.json`,
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      network: net.name,
      anchor: net.anchor,
      cheque: w.value.toString(),
      cash_now_tx: cashed.cash?.hash,
      payment_tx: end.pay!.hash,
      sent_usdc_units: end.pay!.amount,
      anchor_paid_out: end.out,
      anchor_status: end.status,
      note: "A test bank and test details. No real money moves.",
    },
    null,
    2,
  ) + "\n",
);
console.log(`completed: payment ${end.pay!.hash.slice(0, 12)}, the anchor pays out ${end.out}`);
