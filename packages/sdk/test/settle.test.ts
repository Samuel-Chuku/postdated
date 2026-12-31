import { expect, test } from "vitest";
import { Status, type Postdated } from "../src/client.ts";
import { DemoAccounts, newDemoSecrets } from "../src/demo.ts";

/** A pool-held cheque that is due. The first sweep settles it; reads show that only after `lag` more of them. */
function poolCheque(lag: number) {
  let sent = 0;
  let behind = lag;
  const pd = {
    net: { contracts: { pool: "POOL" } },
    getCheque: async () => ({ holder: "POOL", amount: 100n, due: 10n, status: sent && behind-- <= 0 ? Status.Settled : Status.Open }),
    chainTime: async () => 11,
    held: async () => ({ cost: 99n, face: 100n, due: 10n }),
    settleDue: async () => (sent++ ? { hash: "", value: 0 } : { hash: "sweep", value: 1 }),
  };
  return new DemoAccounts(pd as unknown as Postdated, newDemoSecrets());
}

test("settling reports its transaction", async () => {
  expect(await poolCheque(0).settle(1n, () => undefined)).toMatchObject({ hash: "sweep", holder: "pool", gain: "1" });
});
test("a node that is a moment behind doesn't lose the transaction", async () => {
  for (const lag of [1, 2]) expect(await poolCheque(lag).settle(1n, () => undefined)).toMatchObject({ hash: "sweep" });
});
