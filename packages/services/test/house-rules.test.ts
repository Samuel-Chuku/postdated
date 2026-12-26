import { describe, expect, it } from "vitest";
import { dueToSettle, LOW_BALANCE, payerIndex, roundOf, ROUND_SECONDS } from "../src/house-rules.ts";

describe("house bot rules", () => {
  it("keys each round by its 10-minute window, so a repeat in the same window writes nothing new", () => {
    const t = 1_800_000_000;
    const start = t - (t % ROUND_SECONDS);
    expect(roundOf(start)).toBe(roundOf(start + ROUND_SECONDS - 1));
    expect(roundOf(start + ROUND_SECONDS)).toBe(roundOf(start) + 1);
  });

  it("keeps the first account paying until it runs low, then the richer one pays", () => {
    expect(payerIndex([LOW_BALANCE, 0n])).toBe(0);
    expect(payerIndex([LOW_BALANCE - 1n, LOW_BALANCE * 5n])).toBe(1);
    expect(payerIndex([LOW_BALANCE - 1n, 0n])).toBe(0);
  });

  it("settles only open, house-held cheques that are due, at most 5 a round", () => {
    const c = (id: number, due: number, open = true, houseHeld = true) => ({ id: BigInt(id), due: BigInt(due), open, houseHeld });
    const list = [c(1, 90), c(2, 200), c(3, 50, false), c(4, 80, true, false), ...[5, 6, 7, 8, 9, 10].map((i) => c(i, 10))];
    const picked = dueToSettle(list, 100).map((x) => Number(x.id));
    expect(picked).toEqual([1, 5, 6, 7, 8]);
  });
});
