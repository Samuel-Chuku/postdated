// pnpm --filter @postdated/e2e test:tab: on testnet, an agent opens a tab from its allowance and pays a small web service
// 0.01 USDC a request with signatures alone. The service checks each one before it answers, collects once, and the rest
// goes back to the allowance. Then everything a payer or a service could try is refused. Fresh accounts, no secret.
// Takes 2,500 test USDC from the tap. Two minutes of it are the waiting period, in real time.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { Keypair, Postdated, PostdatedError, TAB_NOTICE_S, checkTabPayment, formatUsdc, networkFrom, readTabPayment, setUpWallet, signTab, tabMessage, tabPaymentText, usdc, type Tab, type TabPayment } from "@postdated/sdk";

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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const [owner, agent, seller] = [Keypair.random(), Keypair.random(), Keypair.random()];
await Promise.all([setUpWallet(pd, owner, () => undefined), pd.friendbot(agent.publicKey()), pd.friendbot(seller.publicKey()).then(() => pd.trustUsdc(seller))]);
const to = seller.publicKey();
const expires = BigInt((await pd.chainTime()) + 86_400);
const { value: id } = await pd.openAllowance(owner, { agent: agent.publicKey(), perCheque: usdc("20"), perDay: usdc("50"), expires, amount: usdc("100") });

await refused("a tab over the limit for one cheque", "OverChequeLimit", pd.openTab(agent, id, { to, amount: usdc("20.01"), memo: "Too much" }));
const opened = await pd.openTab(agent, id, { to, amount: usdc("5"), memo: "Cheque lookups" });
const tab = opened.value;
console.log(`ok    the agent opened tab ${tab} with 5 USDC for the service: ${opened.hash}`);
await refused("a cheque in the same hour", "NeedsApproval", pd.writeAsAgent(agent, id, { to, amount: usdc("1"), due: await pd.dueIn(90), memo: "Second" }));
await refused("a second tab in the same hour", "NeedsApproval", pd.openTab(agent, id, { to, amount: usdc("1"), memo: "Second" }));
const theirs = Buffer.from((await pd.tab().message({ id: tab, total: usdc("0.01") })).result);
expect((await pd.tabNotice()) === TAB_NOTICE_S, "the contract's waiting period isn't the SDK's");
expect(theirs.equals(tabMessage(pd.net, tab, usdc("0.01"))), "the SDK signs other bytes than the contract checks");

// ---- the service: no answer without 0.01 USDC ----
const PRICE = usdc("0.01");
let had = 0n;
let last: TabPayment | undefined;
let onChain: Tab | undefined;
const server = createServer(async (req, res) => {
  const pay = readTabPayment(String(req.headers["x-tab-payment"] ?? ""));
  try {
    if (!pay) throw new Error("This costs 0.01 USDC, paid from a tab.");
    onChain ??= await pd.getTab(pay.tab);
    had += checkTabPayment(pd.net, onChain, pay, { me: to, had, price: PRICE });
    last = pay;
    res.end(JSON.stringify({ answer: req.url!.slice(1).toUpperCase() }));
  } catch (e) {
    res.statusCode = 402;
    res.end((e as Error).message);
  }
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address() as { port: number };
const get = async (path: string, payment?: string) => {
  const r = await fetch(`http://127.0.0.1:${port}/${path}`, { headers: payment ? { "x-tab-payment": payment } : {} });
  return { status: r.status, text: await r.text() };
};
const signed = (total: string) => tabPaymentText(signTab(pd.net, agent, tab, usdc(total)));

expect((await get("free")).status === 402, "it answered for free");
await get("first", signed("0.01"));
const started = performance.now();
const COUNT = 200;
for (let n = 2; n <= COUNT; n++) {
  const r = await get(`q${n}`, signed((n / 100).toFixed(2)));
  expect(r.status === 200 && r.text.includes(`Q${n}`), `request ${n}: ${r.text}`);
}
const each = (performance.now() - started) / (COUNT - 1);
expect(had === usdc("2"), `the service counted ${formatUsdc(had)}`);
console.log(`ok    ${COUNT} requests paid 0.01 each, ${each.toFixed(1)} ms a request with signing and checking, no transaction`);
for (const [what, payment] of [
  ["the same payment again", signed("2.00")],
  ["more than the tab holds", signed("5.01")],
  ["someone else's signature", tabPaymentText(signTab(pd.net, seller, tab, usdc("2.01")))],
] as const) {
  const r = await get("more", payment);
  expect(r.status === 402, `${what} was accepted`);
  console.log(`ok    the service refused ${what}: ${r.text}`);
}

// ---- collecting ----
const got = await pd.collectTab(seller, last!);
expect(got.value === usdc("2") && (await pd.usdcBalance(to)) === usdc("2"), "the service wasn't paid");
console.log(`ok    the service collected all ${COUNT} at once, 2 USDC: ${got.hash}`);
expect((await pd.collectTab(seller, last!)).value === 0n, "the same total paid twice");
const old = signTab(pd.net, agent, tab, usdc("1"));
await refused("collecting an older total", "InvalidTotal", pd.collectTab(seller, old));
const forged = { ...last!, total: usdc("5") };
expect(await pd.collectTab(seller, forged).then(() => false, () => true), "a changed total was paid");
expect(await pd.endTab(agent, tab).then(() => false, () => true), "the agent closed the tab without the service");
console.log("ok    sending it again pays nothing, and a changed total or the agent closing it alone fails");
const ended = await pd.endTab(seller, tab, signTab(pd.net, agent, tab, usdc("2.5")));
expect(ended.value === usdc("2.5") && BigInt((await pd.getAllowance(id)).balance) === usdc("97.5"), "the rest didn't reach the allowance");
console.log(`ok    the service took a last 0.50 and closed it, and 2.50 went back to the allowance: ${ended.hash}`);
server.close();

// ---- with the owner's yes, and leaving ----
const terms = { to, amount: usdc("3"), term: 0n, memo: "Another tab", tab: true };
const asked = await pd.requestAsAgent(agent, id, [terms, { to, amount: usdc("4"), term: BigInt(90 * pd.net.daySeconds), memo: "And a cheque" }]);
const yes = await pd.approveRequest(owner, id, { id: asked.value, total: usdc("7") });
const second = yes.value[0]!;
const held = await pd.getTab(second);
expect(held.to === to && BigInt(held.amount) === usdc("3") && BigInt((await pd.getCheque(yes.value[1]!)).amount) === usdc("4"), "the approved tab or cheque is wrong");
console.log(`ok    the owner approved tab ${second} and cheque ${yes.value[1]} with one signature: ${yes.hash}`);
const closed = await pd.closeAllowance(owner, id);
const leaves = Number((await pd.getTab(second)).leaves);
expect(leaves > 0, "closing the allowance didn't start leaving the tab");
console.log(`ok    the owner stopped the agent, and its tab started the ${await pd.tabNotice()} s waiting period: ${closed.hash}`);
const use = signTab(pd.net, agent, second, usdc("1"));
let why = "";
try {
  checkTabPayment(pd.net, await pd.getTab(second), use, { me: to, had: 0n, price: PRICE });
} catch (e) {
  why = (e as Error).message;
}
expect(/closing this tab/.test(why), "the service would still work for a tab that is being left");
expect((await pd.collectTab(seller, use)).value === usdc("1"), "the service couldn't collect in the waiting period");
expect(await pd.endTab(agent, second).then(() => false, () => true), "it ended before the waiting period was over");
while ((await pd.chainTime()) < leaves) await sleep(5_000);
const before = await pd.usdcBalance(owner.publicKey());
const rest = await pd.endTab(agent, second);
expect(rest.value === usdc("2") && (await pd.usdcBalance(owner.publicKey())) - before === usdc("2"), "the rest didn't reach the owner");
console.log(`ok    the service still collected 1, and after the wait the other 2 went to the owner: ${rest.hash}`);
const kinds = (await pd.allowanceEvents([id])).map((e) => e.kind);
expect(kinds.filter((k) => k === "tabOpened").length === 2 && kinds.filter((k) => k === "tabEnded").length === 2, `the events are wrong: ${kinds}`);
