import { describe, expect, it } from "vitest";
import { MEMO_MAX, readRequest, requestLink, type PaymentRequest } from "../src/request.ts";

const to = "GBFPKBIG6NHXVZY32ZYPMXYXYRRV4UBW2XSF5SG5J2XPEKYLNRZQBQJX";
const ask: PaymentRequest = { to, units: 2_505_000_000n, days: 30, memo: "Invoice 12 & café #3" };
const hashOf = (link: string) => new URL(link).hash;

describe("payment request links", () => {
  it("carries the request to the payer unchanged", () => {
    expect(readRequest(hashOf(requestLink("https://x.test", ask)))).toEqual(ask);
  });

  it("keeps the request out of what a browser sends to the server", () => {
    const url = new URL(requestLink("https://x.test", ask));
    expect(url.pathname + url.search).toBe("/write");
  });

  it("says nothing about a page opened without a request", () => {
    for (const h of ["", "#", "#agent"]) expect(readRequest(h)).toBeUndefined();
  });

  it("refuses a request that couldn't be paid as it stands", () => {
    const bad = [`to=${to}`, `to=${to.slice(0, -1)}A&amount=5&days=30`, `amount=5&days=30`, `to=${to}&amount=0.5&days=30`, `to=${to}&amount=-5&days=30`, `to=${to}&amount=1e9&days=30`, `to=${to}&amount=5&days=31`, `to=${to}&amount=9999999999&days=30`];
    for (const q of bad) expect(readRequest(`#${q}`), q).toBe("broken");
  });

  it("drops hidden characters from the memo and caps its length", () => {
    const r = readRequest(`#to=${to}&amount=5&days=7&memo=${encodeURIComponent(`a\u202Eb\u0000${"x".repeat(100)}`)}`);
    expect(r).toMatchObject({ memo: `ab${"x".repeat(MEMO_MAX - 2)}` });
  });
});
