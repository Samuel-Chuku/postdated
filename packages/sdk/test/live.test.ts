/// <reference types="node" />
// The try page against testnet: three accounts, a cheque, the refused cancel, Cash now and settle.
// Spends two tap grants, so it only runs when asked: POSTDATED_LIVE=1 pnpm --filter @postdated/sdk test
import { describe, expect, it } from "vitest";
import dep from "../../../deployments/testnet.json" with { type: "json" };
import { DemoAccounts, Postdated, Status, networkFrom, newDemoSecrets, usdc } from "../src/index.ts";

describe.skipIf(!process.env.POSTDATED_LIVE)("first screen on testnet", () => {
  it("opens three accounts, writes a cheque, refuses the payer's cancel and cashes it early, then settles it and pays the saver out", { timeout: 360_000 }, async () => {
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

    // Cash now: the saver funds the pool, then the receiver sells the cheque at a fresh quote.
    const quote = await pd.quote(w.value);
    expect(quote.face).toBe(usdc(2000));
    expect(quote.price).toBeLessThan(quote.face);
    const received = await pd.usdcBalance(demo.address("receiver"));
    const cash: string[] = [];
    const cp = await demo.cashNow(w.value, (e) => cash.push(`${e.step}:${e.state}:${e.hash ?? ""}:${e.amount ?? ""}`));
    console.log(cash.join("\n"));
    const paid = BigInt(cp.cash!.amount!);
    expect(paid).toBeGreaterThanOrEqual(quote.price);
    expect(await pd.usdcBalance(demo.address("receiver"))).toBe(received + paid);
    expect((await pd.getCheque(w.value)).holder).toBe(pd.net.contracts.pool);
    expect(await pd.sharesOf(demo.address("saver"))).toBeGreaterThan(0n);

    // A retry after it landed sends nothing and reports both steps as already done.
    const again: string[] = [];
    await demo.cashNow(w.value, (e) => again.push(`${e.step}:${e.state}:${e.hash ?? ""}`));
    expect(again).toEqual(["deposit:running", "deposit:done:", "cash:running", "cash:done:"].map((x) => (x.endsWith(":running") ? `${x}:` : x)));

    // Settle: wait for the demo clock to reach the due date, then the pool collects the face.
    const settling: string[] = [];
    await expect(demo.settle(w.value, (e) => settling.push(e.state))).rejects.toMatchObject({ errorName: "NotDue" });
    // A missed clock read (testnet RPC hiccup) just means another wait.
    while ((await pd.chainTime().catch(() => 0)) < Number(due)) await new Promise((r) => setTimeout(r, 3000));
    const s = await demo.settle(w.value, (e) => settling.push(e.state));
    console.log(`settled in ${s.hash}, savers gain ${s.gain}`);
    expect(s.holder).toBe("pool");
    expect(s.amount).toBe(usdc(2000).toString());
    expect(BigInt(s.gain!)).toBeGreaterThan(0n);
    expect(BigInt(s.gain!)).toBeLessThan(usdc(2000) - paid);
    expect((await pd.getCheque(w.value)).status).toBe(Status.Settled);
    expect(await pd.held(w.value)).toBeNull();

    // Settling again sends nothing.
    const twice = await demo.settle(w.value, () => {});
    expect(twice.hash).toBe("");

    // The saver takes everything out: more than it put in, since the pool kept the cheque's discount.
    const put = BigInt(cp.deposit!.amount!);
    const pos = await pd.saverPosition(demo.address("saver"));
    expect(pos.value).toBeGreaterThan(put);
    const out = await demo.withdrawAll(() => {});
    console.log(`saver put in ${put}, estimated ${pos.value}, took out ${out.amount} in ${out.hash}`);
    expect(BigInt(out.amount!)).toBeGreaterThanOrEqual(pos.value);
    expect(await pd.usdcBalance(demo.address("saver"))).toBe(BigInt(out.amount!));
    expect(await pd.sharesOf(demo.address("saver"))).toBe(0n);
    expect((await demo.withdrawAll(() => {})).hash).toBe("");
  });

  it("reads recent cheques newest first, filtered by state, with the tx that wrote each", { timeout: 60_000 }, async () => {
    const pd = new Postdated(networkFrom(dep));
    const all = await pd.cheques.recent({ limit: 5 });
    expect(all.length).toBeGreaterThan(0);
    const ids = all.map((r) => r.cheque.id);
    expect([...ids].sort((a, b) => Number(b - a))).toEqual(ids);
    for (const r of all) expect(r.writeTx).toMatch(/^[0-9a-f]{64}$/);
    const settled = await pd.cheques.recent({ state: "settled", limit: 3 });
    expect(settled.every((r) => r.cheque.status === Status.Settled)).toBe(true);
    for (const r of settled) expect(r.closeTx).toMatch(/^[0-9a-f]{64}$/);
    for (const r of all) expect(r.writtenAt).toBeGreaterThan(1_700_000_000);
    // The try page's cheques are cashed early, so recent settled ones carry the pool's price.
    expect(settled.some((r) => r.soldFor !== undefined && r.soldFor < r.cheque.amount)).toBe(true);
  });
});
