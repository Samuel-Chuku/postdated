// Pay someone with a cheque, and cash one early. Runs on testnet with fresh accounts and no keys of yours:
//   pnpm --filter @postdated/e2e example
import { readFileSync } from "node:fs";
import { DemoAccounts, Postdated, formatUsdc, newDemoSecrets, networkFrom, usdc } from "@postdated/sdk";

const deployments = JSON.parse(readFileSync(new URL("../../../deployments/testnet.json", import.meta.url), "utf8"));
const pd = new Postdated(networkFrom(deployments));

// Three throwaway accounts with test USDC. In your app these are your users' own signers.
const demo = new DemoAccounts(pd, newDemoSecrets());
await demo.setup((e) => e.state === "running" && console.log("setting up:", e.step));
const { payer, receiver } = demo.keys;

// The payer locks 250 USDC, payable in 90 days.
const due = await pd.dueIn(90);
const written = await pd.write(payer, { to: receiver.publicKey(), amount: usdc("250"), due, memo: "Invoice 12" });
console.log(`cheque ${written.value} written: ${written.hash}`);

// The payer can't take it back.
console.log("payer tries to cancel:", (await pd.releaseRefusal(payer, written.value))?.errorName);

// The receiver cashes it now, for at least what the pool just quoted.
const { price } = await pd.quote(written.value);
const cashed = await pd.cashNow(receiver, written.value, price);
console.log(`cashed for ${formatUsdc(cashed.value)} USDC: ${cashed.hash}`);
