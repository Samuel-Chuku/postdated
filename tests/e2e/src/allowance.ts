// pnpm --filter @postdated/e2e test:allowance: on testnet, an owner gives an agent an allowance, the agent hires another
// agent and pays by cheque, the worker checks the money is locked before starting and cashes early, and the contract
// refuses everything outside the owner's limits. For more than one cheque an hour the agent asks, and the owner signs. Fresh accounts, no secret. Takes 7,500 test USDC from the tap.
import { readFileSync } from "node:fs";
import { DemoAccounts, Keypair, Postdated, PostdatedError, Status, formatUsdc, networkFrom, newDemoSecrets, setUpWallet, usdc } from "@postdated/sdk";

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

const term = BigInt(90 * pd.net.daySeconds);
const expires = BigInt((await pd.chainTime()) + 7 * 86_400);
const opened = await pd.openAllowance(owner, { agent: agent.publicKey(), perCheque: usdc("100"), perDay: usdc("250"), expires, amount: usdc("600") });
const id = opened.value;
expect((await pd.availableTo(id)) === usdc("100"), "the agent can't write 100");
console.log(`ok    the owner opened allowance ${id}: 600 USDC, 100 a cheque, 250 a day, 7 days: ${opened.hash}`);

// The longest list, with the longest memos, still fits in one transaction. Another owner's, so it runs alongside.
const longest = (async () => {
  const [saver, other] = [Keypair.random(), Keypair.random()];
  await Promise.all([setUpWallet(pd, saver, () => undefined), pd.friendbot(other.publicKey())]);
  const big = await pd.openAllowance(saver, { agent: other.publicKey(), perCheque: usdc("5"), perDay: usdc("100"), expires, amount: usdc("100") });
  const all = await pd.requestAsAgent(other, big.value, Array.from({ length: 20 }, () => ({ to, amount: usdc("5"), term, memo: "\u{1F4DD}".repeat(64) })));
  const twenty = await pd.approveRequest(saver, big.value, { id: all.value, total: usdc("100") });
  expect(twenty.value.length === 20 && BigInt((await pd.getAllowance(big.value)).balance) === 0n, "20 cheques weren't written");
  console.log(`ok    a list of 20 was approved with one signature: ${twenty.hash}`);
})();
longest.catch(() => undefined);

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

// Anything more waits for the owner's own signature.
await refused("a second cheque within the hour, alone", "NeedsApproval", job("10", "Proofread"));
const ask = (amounts: string[], memo: string) => pd.requestAsAgent(agent, id, amounts.map((amount) => ({ to, amount: usdc(amount), term, memo })));
await refused("asking for 101", "OverChequeLimit", ask(["101"], "Too much"));
await refused("asking for more than the day allows", "OverDayLimit", ask(["100", "51"], "Too many"));
const first = await ask(["100"], "Proofread");
const newer = await ask(["60", "40"], "Proofread");
const waiting = (await pd.lastRequests([id])).get(id)!;
expect(waiting.id === newer.value && waiting.total === usdc("100") && waiting.payments.length === 2 && BigInt((await pd.getAllowance(id)).balance) === usdc("500"), "the request is wrong, or moved money");
console.log(`ok    the agent asked for 60 and 40, and nothing moved: ${newer.hash}`);
await refused("the owner approving a list that was replaced", "NoRequest", pd.approveRequest(owner, id, { id: first.value, total: usdc("100") }));
await refused("the owner approving another total", "TotalMismatch", pd.approveRequest(owner, id, { id: newer.value, total: usdc("99") }));
expect(await pd.approveRequest(agent, id, waiting).then(() => false, () => true), "the agent approved its own request");
const yes = await pd.approveRequest(owner, id, waiting);
const written = await pd.getCheques(yes.value);
expect(written.length === 2 && written.every((c) => c.status === Status.Open && c.holder === to) && BigInt(written[0]!.amount) === usdc("60"), "the approved cheques are wrong");
console.log(`ok    the owner approved it, and cheques ${yes.value.join(" and ")} were written together: ${yes.hash}`);
await refused("approving it twice", "NoRequest", pd.approveRequest(owner, id, waiting));
const no = await ask(["5"], "Coffee");
await pd.declineRequest(owner, id, no.value);
await refused("approving a declined request", "NoRequest", pd.approveRequest(owner, id, { id: no.value, total: usdc("5") }));
expect((await pd.availableTo(id)) === usdc("50"), "50 should be left for today");

await longest;
const events = await pd.allowanceEvents([id]);
const kinds = events.map((e) => e.kind);
expect(["requested", "approved", "declined"].every((k) => kinds.includes(k as (typeof kinds)[number])) && kinds.filter((k) => k === "wrote").length === 3, `the events are wrong: ${kinds}`);
const second = { value: yes.value[0]! };
await pd.release(worker, second.value);
const before = await pd.usdcBalance(owner.publicKey());
const back = await pd.reclaimReturned(agent, second.value);
expect((await pd.usdcBalance(owner.publicKey())) - before === usdc("60"), "the returned cheque didn't reach the owner");
console.log(`ok    the worker returned cheque ${second.value}, and its money went to the owner, not the agent: ${back.hash}`);

const closed = await pd.closeAllowance(owner, id);
expect(closed.value === usdc("400"), `the owner got ${formatUsdc(closed.value)} back`);
console.log(`ok    the owner closed it and got ${formatUsdc(closed.value)} USDC back: ${closed.hash}`);
await refused("a cheque after closing", "Closed", job("1", "Still here?"));
