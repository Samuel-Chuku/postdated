import { describe, expect, it } from "vitest";
import { priceFor } from "../src/pricing.ts";

describe("Cash now pricing matches the contract", () => {
  it("reproduces the spec's test vector (the acceptance test quote_matches_the_spec_test_vector checks the contract against it)", () => {
    // F = 2,000 USDC, 30 days, 7%, fee 10% of the discount.
    const p = priceFor(20_000_000_000n, 30, 700, 1000);
    expect(p.price).toBe(19_885_589_757n);
    expect(p.fee).toBe(11_441_024n);
    expect(p.price + p.fee).toBe(19_897_030_781n);
    expect(p.savers).toBe(102_969_219n);
  });

  it("charges nothing for a cheque due today and rounds in the pool's favour", () => {
    expect(priceFor(20_000_000_000n, 0, 700, 1000).price).toBe(20_000_000_000n);
    const p = priceFor(1n, 90, 700, 1000);
    expect(p.price).toBe(0n);
  });
});
