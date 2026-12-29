// pnpm --filter @postdated/e2e test:allowance: on testnet, an owner gives an agent an allowance, the agent hires another
// agent and pays by cheque, the worker checks the money is locked before starting and cashes early, and the contract
// refuses everything outside the owner's limits. Fresh accounts, no secret. Takes 5,000 test USDC from the tap.
import { readFileSync } from "node:fs";
import { DemoAccounts, Keypair, Postdated, PostdatedError, Status, formatUsdc, networkFrom, newDemoSecrets, usdc } from "@postdated/sdk";

const pd = new Postdated(networkFrom(JSON.parse(readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"))));
function expect(ok: boolean, what: string) {
  if (!ok) throw new Error(what);
}
async function refused(what: string, name: string, attempt: Promise<unknown>) {
  const e = await attempt.then(
    () => undefined,
    (x: unknown) => x as PostdatedError,
  );
  expect(e?.errorName === name, `${what}: expected ${name}, got ${e?.label ?? e?.message ?? "no refusal"}`);
  console.log(`ok    ${what}: refused, ${e!.label}`);
}

const demo = new DemoAccounts(pd, newDemoSecrets());
const agent = Keypair.random();
await Promise.all([demo.setup(() => undefined), pd.friendbot(agent.publicKey())]);
const { payer: owner, receiver: worker } = demo.keys;
const to = demo.address("receiver");

const expires = BigInt((await pd.chainTime()) + 7 * 86_400);
const opened = await pd.openAllowance(owner, { agent: agent.publicKey(), perCheque: usdc("100"), perDay: usdc("250"), expires, amount: usdc("600") });
const id = opened.value;
expect((await pd.availableTo(id)) === usdc("100"), "the agent can't write 100");
console.log(`ok    the owner opened allowance ${id}: 600 USDC, 100 a cheque, 250 a day, 7 days: ${opened.hash}`);

const job = async (amount: string, memo: string) => pd.writeAsAgent(agent, id, { to, amount: usdc(amount), due: await pd.dueIn(90), memo });
await refused("a 101 USDC cheque", "OverChequeLimit", job("101", "Too much"));

const paid = await job("100", "Translate 40 pages");
const [seen] = await pd.getCheques([paid.value]);
expect(seen!.holder === to && BigInt(seen!.amount) === usdc("100") && seen!.status === Status.Open, "the worker's cheque isn't locked");
expect((await pd.usdcBalance(agent.publicKey())) === 0n, "the agent holds USDC");
console.log(`ok    the agent hired the worker with cheque ${paid.value}, and the worker saw 100 USDC locked: ${paid.hash}`);

const { price } = await pd.quote(paid.value);
const cashed = await pd.cashNow(worker, paid.value, price);
console.log(`ok    the worker cashed it now for ${formatUsdc(cashed.value)} USDC: ${cashed.hash}`);

const second = await job("100", "Proofread");
await refused("a third 100 the same day", "OverDayLimit", job("100", "One too many"));
expect((await pd.availableTo(id)) === usdc("50"), "50 should be left for today");

await pd.release(worker, second.value);
const before = await pd.usdcBalance(owner.publicKey());
const back = await pd.reclaimReturned(agent, second.value);
expect((await pd.usdcBalance(owner.publicKey())) - before === usdc("100"), "the returned cheque didn't reach the owner");
console.log(`ok    the worker returned cheque ${second.value}, and its money went to the owner, not the agent: ${back.hash}`);

const closed = await pd.closeAllowance(owner, id);
expect(closed.value === usdc("400"), `the owner got ${formatUsdc(closed.value)} back`);
console.log(`ok    the owner closed it and got ${formatUsdc(closed.value)} USDC back: ${closed.hash}`);
await refused("a cheque after closing", "Closed", job("1", "Still here?"));
