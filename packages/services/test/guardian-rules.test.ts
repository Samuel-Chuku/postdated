import { describe, expect, it } from "vitest";
import { decide, MIN_MOVE, UNIT, type Reading } from "../src/guardian-rules.ts";

const u = (n: number) => BigInt(n) * UNIT;
const base: Reading = { status: 0, utilisation: 0, cash: u(10_000), parked: 0n, value: u(10_000), maxVenueBps: 5000n, highUtilReads: 0 };

describe("guardian rules", () => {
  it("pulls everything out when the venue goes on ice", () => {
    expect(decide({ ...base, status: 2, cash: u(6_000), parked: u(4_000) })).toMatchObject({ kind: "unpark", amount: u(4_000) });
  });

  it("pulls everything out when the venue is frozen", () => {
    expect(decide({ ...base, status: 4, cash: u(6_000), parked: u(4_000) })).toMatchObject({ kind: "unpark", amount: u(4_000) });
  });

  it("never parks while the venue isn't active", () => {
    for (const status of [2, 3, 4, 5, 6]) expect(decide({ ...base, status }).kind).toBe("none");
  });

  it("parks spare cash above the 20% buffer, never past the pool's venue cap", () => {
    const a = decide(base);
    expect(a.kind).toBe("park");
    // spare is 8,000 but the cap is 50% of 10,000, less a 0.1% margin
    expect(a.kind === "park" && a.amount).toBe(u(4_995));
    expect(decide({ ...base, cash: u(5_005), parked: u(4_995) }).kind).toBe("none");
  });

  it("takes back the excess when the parked share is over the pool's venue cap", () => {
    const over = { ...base, cash: u(3_000), parked: u(7_000) };
    expect(decide(over)).toMatchObject({ kind: "unpark", amount: u(2_000) });
    // Below MIN_MOVE it still moves, in whole USDC
    expect(decide({ ...base, cash: u(4_997), parked: u(5_003) + UNIT / 2n })).toMatchObject({ kind: "unpark", amount: u(3) });
    expect(decide({ ...base, cash: u(5_000), parked: u(5_000) + UNIT / 2n }).kind).toBe("none");
    // Once back at the cap it stays put
    expect(decide({ ...base, cash: u(5_000), parked: u(5_000) }).kind).toBe("none");
  });

  it("leaves completely, not just the excess, when the venue is unsafe", () => {
    const over = { ...base, cash: u(3_000), parked: u(7_000) };
    expect(decide({ ...over, status: 2 })).toMatchObject({ kind: "unpark", amount: u(7_000) });
    expect(decide({ ...over, utilisation: 0.97, highUtilReads: 2 })).toMatchObject({ kind: "unpark", amount: u(7_000) });
  });

  it("keeps the 20% buffer when the cap isn't the limit", () => {
    const a = decide({ ...base, cash: u(3_000), parked: u(2_000), value: u(10_000), maxVenueBps: 9000n });
    expect(a).toMatchObject({ kind: "park", amount: u(1_000) });
  });

  it("doesn't move dust", () => {
    expect(decide({ ...base, cash: u(2_000) + MIN_MOVE - 1n, parked: u(8_000) - MIN_MOVE + 1n, maxVenueBps: 9000n }).kind).toBe("none");
  });

  it("unparks after 3 reads above 95% utilisation, not before", () => {
    const hot = { ...base, utilisation: 0.97, cash: u(6_000), parked: u(4_000) };
    expect(decide({ ...hot, highUtilReads: 1 }).kind).toBe("none");
    expect(decide({ ...hot, highUtilReads: 2 })).toMatchObject({ kind: "unpark", amount: u(4_000) });
  });

  it("tops cash back up to the buffer when it falls below 10%", () => {
    expect(decide({ ...base, cash: u(500), parked: u(5_000) })).toMatchObject({ kind: "unpark", amount: u(1_500) });
  });
});
