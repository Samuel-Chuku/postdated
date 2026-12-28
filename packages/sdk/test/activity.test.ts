import { describe, expect, it } from "vitest";
import { poolActivity } from "../src/activity.ts";

const at = { tx: "t", ledger: 9, at: 45 };

describe("poolActivity", () => {
  it("reads a saver's deposit and withdrawal", () => {
    expect(poolActivity(["deposited", "GA"], { amount: 5n, shares: 4n }, at)).toEqual({ kind: "deposit", amount: 5n, ...at });
    expect(poolActivity(["withdrawn", "GA"], { amount: 5n, shares: 4n }, at)).toEqual({ kind: "withdraw", amount: 5n, ...at });
  });

  it("gives what the holder was paid for a cashed cheque, and the face of a settled one", () => {
    expect(poolActivity(["cashed", 7n], { holder: "GA", price: 98n, fee: 1n }, at)).toEqual({ kind: "cash", amount: 98n, cheque: 7n, ...at });
    expect(poolActivity(["settled", 7n], { face: 100n }, at)).toEqual({ kind: "settle", amount: 100n, cheque: 7n, ...at });
  });

  it("says whether the guardian or someone else brought cash back", () => {
    expect(poolActivity(["parked"], { amount: 6n }, at)).toEqual({ kind: "lend", amount: 6n, ...at });
    expect(poolActivity(["unparked"], { amount: 6n, by_guardian: false }, at)).toEqual({ kind: "return", amount: 6n, byGuardian: false, ...at });
  });

  it("skips events that move no money", () => {
    expect(poolActivity(["param_set", "paused"], {}, at)).toBeUndefined();
  });
});
