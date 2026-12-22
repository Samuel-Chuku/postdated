import { describe, expect, it } from "vitest";
import { amountInWords, wholeInWords } from "./words.ts";
import { formatExact, formatUsdc, toCents } from "./money.ts";
import { shownState } from "./Cheque.tsx";

const USDC = 10_000_000n;

describe("amountInWords", () => {
  it("writes the try page's cheque the way the spec shows it", () => {
    expect(amountInWords(2000n * USDC)).toBe("Two thousand and 00/100 USDC");
  });
  it("writes the Cash now price with its cents, rounded half up", () => {
    expect(amountInWords(19_885_589_757n)).toBe("One thousand nine hundred eighty-eight and 56/100 USDC");
  });
  it("handles teens, tens, hundreds and scale words", () => {
    expect(wholeInWords(0n)).toBe("zero");
    expect(wholeInWords(13n)).toBe("thirteen");
    expect(wholeInWords(40n)).toBe("forty");
    expect(wholeInWords(105n)).toBe("one hundred five");
    expect(wholeInWords(1_000_000n)).toBe("one million");
    expect(wholeInWords(2_000_017n)).toBe("two million seventeen");
    expect(wholeInWords(170_141_183_460_469_231_731_687_303_715_884_105_727n)).toMatch(/^one hundred seventy undecillion/);
  });
  it("writes amounts under one dollar", () => {
    expect(amountInWords(4_999_999n)).toBe("Zero and 50/100 USDC");
    expect(amountInWords(1n)).toBe("Zero and 00/100 USDC");
  });
  it("carries a rounded-up cent into the whole number", () => {
    expect(amountInWords(9_999_950_000n)).toBe("One thousand and 00/100 USDC");
  });
});

describe("money", () => {
  it("rounds half up from 7 decimals to cents", () => {
    expect(formatUsdc(19_885_589_757n)).toBe("1,988.56");
    expect(formatUsdc(50_000n)).toBe("0.01");
    expect(formatUsdc(49_999n)).toBe("0.00");
    expect(toCents(-114_410_240n)).toEqual({ negative: true, whole: 11n, cents: 44n });
  });
  it("uses the true minus sign and never shows −0.00", () => {
    expect(formatUsdc(-114_410_240n)).toBe("\u221211.44");
    expect(formatUsdc(-1n)).toBe("0.00");
  });
  it("keeps all seven decimals for the Ledger's title", () => {
    expect(formatExact(19_885_589_757n)).toBe("1,988.5589757");
  });
});

describe("the lock rule", () => {
  const base = { number: 42, writeTx: "7a3f" };
  it("draws an on-chain state only when the id and the write tx are both known", () => {
    expect(shownState({ ...base, state: "locked" })).toBe("locked");
    expect(shownState({ ...base, state: "locked", writeTx: undefined })).toBe("pending");
    expect(shownState({ ...base, state: "held", number: undefined })).toBe("pending");
    expect(shownState({ ...base, state: "paid", writeTx: "" })).toBe("pending");
  });
  it("draws a specimen as a draft, whatever its intended state", () => {
    expect(shownState({ ...base, state: "locked", specimen: true })).toBe("draft");
  });
});
