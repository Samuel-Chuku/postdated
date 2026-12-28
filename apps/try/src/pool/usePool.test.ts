import { describe, expect, it } from "vitest";
import { sharesFor } from "./usePool.ts";

describe("shares for a withdrawal", () => {
  const p = { shares: 1_000_000_000n, value: 1_000_046_000n, totalShares: 5_000_000_000n };

  it("burns every share when the amount is the whole value as shown in cents, rounded either way", () => {
    expect(sharesFor(1_000_000_000n, p)).toBe(p.shares);
    expect(sharesFor(1_000_100_000n, { ...p, value: 1_000_060_000n })).toBe(p.shares);
  });

  it("burns only its part for less", () => {
    expect(sharesFor(500_023_000n, p)).toBe(500_000_000n);
    expect(sharesFor(999_900_000n, p)).toBeLessThan(p.shares);
  });
});
