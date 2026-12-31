// pnpm --filter @postdated/e2e test:refusals: every move the contracts must refuse, sent to testnet for real. Each one
// has to land as a failed transaction with the right error. Needs no secret; takes 5,000 test USDC from the tap.
import { readFileSync } from "node:fs";
import { DemoAccounts, Postdated, networkFrom, newDemoSecrets, usdc, type Deployments } from "@postdated/sdk";

const root = new URL("../../../", import.meta.url).pathname;
const pd = new Postdated(networkFrom(JSON.parse(readFileSync(`${root}deployments/testnet.json`, "utf8")) as Deployments));
const demo = new DemoAccounts(pd, newDemoSecrets());
const { payer, receiver, saver } = demo.keys;
await demo.setup(() => undefined);

const start = await pd.dueIn(0);
const w = await pd.writeAll(payer, [240n, 14n].map((s) => ({ to: demo.address("receiver"), amount: usdc(20), due: start + s, memo: "e2e: refusals" })));
const [later, soon] = w.value as [bigint, bigint];

const refused = async (what: string, call: Parameters<Postdated["sendRefused"]>[1], who: typeof payer, id: bigint) => {
  const no = await (call === "release" ? pd.releaseRefusal(who, id) : call === "settle" ? pd.settleRefusal(who, id) : pd.cashRefusal(who, id));
  const hash = no?.code ? await pd.sendRefused(who, call, id, no.code) : undefined;
  console.log(`${hash ? "ok  " : "FAIL"}  ${what}: ${no?.label ?? "not refused"} ${hash ?? "no transaction"}`);
  if (!hash) process.exitCode = 1;
};
await refused("the payer takes a cheque back", "release", payer, later);
await refused("settling early", "settle", payer, later);
await refused("the saver cashes Ada's cheque", "cash_now", saver, later);
await demo.cashNow(later, () => undefined);
await refused("cashing it a second time", "cash_now", receiver, later);
await demo.settle(soon, () => undefined);
await refused("settling it twice", "settle", payer, soon);
await refused("taking back a paid cheque", "release", payer, soon);
if (await pd.sendRefused(payer, "settle", later, 99)) {
  console.log("FAIL  a refusal with another error was accepted");
  process.exitCode = 1;
}
