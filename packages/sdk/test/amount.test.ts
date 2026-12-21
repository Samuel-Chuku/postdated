import { describe, expect, it } from "vitest";
import { amountInWords, formatUsdc, usdc } from "../src/amount.ts";

describe("usdc amounts", () => {
  it("parses whole, grouped and fractional amounts into 7-decimal units", () => {
    expect(usdc("2000")).toBe(20_000_000_000n);
    expect(usdc("2,000.5")).toBe(20_005_000_000n);
    expect(usdc(0.0000001)).toBe(1n);
  });
  it("rejects negatives, junk and more than 7 decimals", () => {
    expect(() => usdc("-1")).toThrow();
    expect(() => usdc("1.00000001")).toThrow();
    expect(() => usdc("ten")).toThrow();
  });
  it("formats units with two decimals and keeps the rest when present", () => {
    expect(formatUsdc(20_000_000_000n)).toBe("2,000.00");
    expect(formatUsdc(19_885_589_757n)).toBe("1,988.5589757");
    expect(formatUsdc(0n)).toBe("0.00");
  });
  it("writes the amount line the way a cheque does", () => {
    expect(amountInWords(usdc("2000"))).toBe("Two thousand and 00/100");
    expect(amountInWords(usdc("1988.56"))).toBe("One thousand nine hundred eighty-eight and 56/100");
    expect(amountInWords(usdc("0.5"))).toBe("Zero and 50/100");
    expect(amountInWords(usdc("1250015"))).toBe("One million two hundred fifty thousand fifteen and 00/100");
  });
});
