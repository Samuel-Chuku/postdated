/// <reference types="node" />
// The try page's first screen against testnet: three accounts, a cheque, the refused cancel.
// Spends two tap grants, so it only runs when asked: POSTDATED_LIVE=1 pnpm --filter @postdated/sdk test
import { describe, expect, it } from "vitest";
import dep from "../../../deployments/testnet.json" with { type: "json" };
import { DemoAccounts, Postdated, Status, networkFrom, newDemoSecrets, usdc } from "../src/index.ts";

describe.skipIf(!process.env.POSTDATED_LIVE)("first screen on testnet", () => {
  it("opens three accounts, writes a cheque and refuses the payer's cancel", { timeout: 180_000 }, async () => {
    const pd = new Postdated(networkFrom(dep));
    const demo = new DemoAccounts(pd, newDemoSecrets());
    const events: string[] = [];
    const progress = await demo.setup((e) => events.push(`${e.step}:${e.state}:${e.hash ?? ""}`));
    console.log(events.join("\n"));
    expect(Object.keys(progress).sort()).toEqual(["claim-payer", "claim-saver", "fund", "open"]);

    const before = await pd.usdcBalance(demo.address("payer"));
    const due = await pd.dueIn(30);
    const w = await pd.write(demo.keys.payer, { to: demo.address("receiver"), amount: usdc(2000), due, memo: "live test" });
    console.log(`cheque ${w.value} written in ${w.hash}`);
    expect(await pd.usdcBalance(demo.address("payer"))).toBe(before - usdc(2000));

    const refusal = await pd.releaseRefusal(demo.keys.payer, w.value);
    expect(refusal?.errorName).toBe("NotHolder");
    const c = await pd.getCheque(w.value);
    expect(c.status).toBe(Status.Open);
    expect(c.holder).toBe(demo.address("receiver"));
  });
});
