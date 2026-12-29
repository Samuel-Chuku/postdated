// pnpm --filter @postdated/e2e test:team: one signature pays a full list of 20 on testnet, 21 are refused by the
// contract, and one of the cheques is cashed early like any other. Fresh accounts, no secret.
// Takes 5,000 test USDC from the tap.
import { readFileSync } from "node:fs";
import { BATCH_LIMITS, DemoAccounts, Postdated, PostdatedError, formatUsdc, networkFrom, newDemoSecrets, usdc } from "@postdated/sdk";

const pd = new Postdated(networkFrom(JSON.parse(readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"))));
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}

const demo = new DemoAccounts(pd, newDemoSecrets());
await demo.setup((e) => e.state === "running" && console.log("setting up:", e.step));
const { payer, receiver } = demo.keys;
const people = [demo.address("receiver"), demo.address("saver")];

const due = await pd.dueIn(90);
const list = (n: number) => Array.from({ length: n }, (_, i) => ({ to: people[i % 2]!, amount: usdc("10") + BigInt(i), due, memo: `Payslip ${i + 1}` }));

const refused = await pd.writeAll(payer, list(BATCH_LIMITS.payments + 1)).then(
  () => undefined,
  (e: unknown) => e as PostdatedError,
);
expect(refused?.errorName === "TooManyPayments", `21 payments gave ${refused?.label ?? refused?.message ?? "no refusal"}`);
console.log("ok    21 payments: refused,", refused!.label);

const before = await pd.usdcBalance(payer.publicKey());
const payments = list(BATCH_LIMITS.payments);
const total = payments.reduce((sum, p) => sum + p.amount, 0n);
const { value: ids, hash } = await pd.writeAll(payer, payments);
const cheques = await pd.getCheques(ids);
expect(cheques.length === payments.length, `${cheques.length} cheques written`);
payments.forEach((p, i) => expect(cheques[i]!.holder === p.to && BigInt(cheques[i]!.amount) === p.amount && cheques[i]!.memo === p.memo, `cheque ${ids[i]} isn't what was asked`));
expect(before - (await pd.usdcBalance(payer.publicKey())) === total, "the payer didn't pay exactly the total");
console.log(`ok    ${ids.length} cheques in one transaction, ${ids[0]} to ${ids.at(-1)}, ${formatUsdc(total)} USDC locked: ${hash}`);

expect((await pd.releaseRefusal(payer, ids[0]!))?.errorName === "NotHolder", "the payer could cancel");
console.log("ok    the payer can't cancel them");

const { price } = await pd.quote(ids[0]!);
const cashed = await pd.cashNow(receiver, ids[0]!, price);
console.log(`ok    cheque ${ids[0]} cashed now for ${formatUsdc(cashed.value)} USDC: ${cashed.hash}`);
