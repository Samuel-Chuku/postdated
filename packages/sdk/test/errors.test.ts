import { describe, expect, it } from "vitest";
import { contractError, errorFromName, toPostdatedError } from "../src/errors.ts";

describe("contract errors", () => {
  it("decodes a payer's refused release as NotHolder with the reason", () => {
    const e = contractError("cheque", 'HostError: Error(Contract, #5)\n\nEvent log...')!;
    expect(e.errorName).toBe("NotHolder");
    expect(e.code).toBe(5);
    expect(e.label).toBe("NotHolder (cheque error 5)");
    expect(e.message).toMatch(/payer can't cancel/);
  });
  it("uses each contract's own numbering", () => {
    expect(contractError("tap", "Error(Contract, #1)")!.errorName).toBe("AlreadyClaimed");
    expect(contractError("pool", "Error(Contract, #8)")!.errorName).toBe("VenueNotActive");
  });
  it("maps a binding's Err name back to its code", () => {
    expect(errorFromName("pool", "NotHolder").code).toBe(16);
  });
  it("is not fooled by non-contract failures", () => {
    expect(contractError("cheque", "socket hang up")).toBeUndefined();
  });
  it("never repeats a URL from a library error", () => {
    const e = toPostdatedError(undefined, new Error("fetch failed https://rpc.example/key=abc123 boom\nstack"));
    expect(e.message).not.toContain("abc123");
    expect(e.message).not.toContain("stack");
  });
});
