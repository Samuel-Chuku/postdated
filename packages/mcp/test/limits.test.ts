import { usdc } from "@postdated/sdk";
import { describe, expect, it } from "vitest";
import { DAY, askLimits, fromOptions, load, same, save, type Limits, type Most } from "../src/limits.ts";

const NOW = 1_000_000;
const start: Limits = { deposit: usdc(1000), perCheque: usdc(100), perDay: usdc(250), expires: BigInt(NOW + 30 * DAY + 77) };
const most: Most = { deposit: usdc(2500), perCheque: usdc(10_000), perDay: usdc(50_000), days: 90 };

function person(...answers: string[]) {
  const seen: string[] = [];
  const said: string[] = [];
  return { seen, said, run: (from = start) => askLimits(async (q) => (seen.push(q), answers.shift() ?? ""), (l) => said.push(l), from, most, NOW) };
}

describe("options", () => {
  it("change only what they name", () => {
    expect(fromOptions({ "per-cheque": "50" }, start, most, NOW)).toEqual({ ...start, perCheque: usdc(50) });
    expect(fromOptions({ days: "7" }, start, most, NOW).expires).toBe(BigInt(NOW + 7 * DAY));
  });

  it("are refused before anything is sent when the contract would refuse them", () => {
    const refused = (o: object, from = start) => () => fromOptions(o, from, most, NOW);
    expect(refused({ "per-cheque": "10001" })).toThrow("at most 10,000.00");
    expect(refused({ "per-day": "50001" })).toThrow("at most 50,000.00");
    expect(refused({ deposit: "2501" })).toThrow("at most 2,500.00");
    expect(refused({ deposit: "0" })).toThrow("more than zero");
    expect(refused({ deposit: "lots" })).toThrow("amount in USDC");
    expect(refused({ days: "91" })).toThrow("at most 90 days");
    expect(refused({ days: "" })).toThrow("more than zero");
    expect(refused({ "per-cheque": "300" })).toThrow("can't be less than one cheque");
    expect(refused({ "per-cheque": "50" }, { ...start, expires: BigInt(NOW) })).toThrow("--days");
  });
});

describe("questions", () => {
  it("show the most, and Enter keeps every value exactly", async () => {
    const p = person();
    expect(same(await p.run(), start)).toBe(true);
    expect(p.seen[0]).toContain("Up to 2,500. [1,000]");
    expect(p.seen[3]).toContain("Up to 90. [30]");
  });

  it("explain a wrong answer and ask again", async () => {
    const p = person("9999", "500", "abc", "40", "10", "200", "14");
    expect(await p.run()).toEqual({ deposit: usdc(500), perCheque: usdc(40), perDay: usdc(200), expires: BigInt(NOW + 14 * DAY) });
    expect(p.said).toHaveLength(3);
  });

  it("never suggest a value that would be refused", async () => {
    const p = person("", "400");
    const r = await p.run({ ...start, deposit: usdc(9000) });
    expect([r.deposit, r.perCheque, r.perDay]).toEqual([usdc(2500), usdc(400), usdc(400)]);
    expect(p.said).toEqual([]);
  });
});

it("a change that stopped halfway is read back whole", () => {
  expect(load(save(start))).toEqual(start);
  expect(load(undefined)).toBeUndefined();
  expect(load("1,2,3")).toBeUndefined();
});
