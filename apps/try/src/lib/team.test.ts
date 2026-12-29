import { describe, expect, it } from "vitest";
import { Keypair, usdc } from "@postdated/sdk";
import { readTeam, teamTotal } from "./team.ts";

const [a, b] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
const problems = (text: string, payer?: string) => readTeam(text, payer).map((r) => r.problem);

describe("a pasted team payment", () => {
  it("reads commas, semicolons and a spreadsheet's tabs, and skips empty lines", () => {
    const rows = readTeam(`${a}, 1250.50, 30, December, week 1\n\n${b};400;90;Bonus\r\n${b}\t7\t60\tJanuary`);
    expect(rows).toEqual([
      { to: a, units: usdc("1250.50"), days: 30, memo: "December, week 1", problem: undefined },
      { to: b, units: usdc("400"), days: 90, memo: "Bonus", problem: undefined },
      { to: b, units: usdc("7"), days: 60, memo: "January", problem: undefined },
    ]);
    expect(teamTotal(rows)).toBe(usdc("1657.50"));
  });
  it("names what is wrong with a line", () => {
    expect(problems("GABC,5,30")).toEqual(["address"]);
    expect(problems(`${a},0.5,30`)).toEqual(["amount"]);
    expect(problems(`${a},-5,30`)).toEqual(["amount"]);
    expect(problems(`${a},ten,30`)).toEqual(["amount"]);
    expect(problems(`${a},10000,30\n${b},10000.0000001,30`)).toEqual([undefined, "tooLarge"]);
    expect(problems(`${a},5,6\n${a},5,7\n${a},5,170\n${a},5,171\n${a},5`)).toEqual(["days", undefined, undefined, "days", "days"]);
    expect(problems(`${a},5,30`, a)).toEqual(["self"]);
  });
  it("never reads a thousands comma as a smaller payment", () => {
    expect(problems(`${a},1,100,30`)).toEqual(["amount"]);
    expect(problems(`${a},100,100,Invoice 30`)).toEqual([undefined]);
    // "1,250" splits into amount 1 and days 250.
    expect(problems(`${a},1,250`)).toEqual(["days"]);
    expect(problems(`${a};1,250;30`)).toEqual(["amount"]);
  });
  it("refuses the same person on the same date twice, but takes instalments", () => {
    expect(problems(`${a},5,30\n${a},9,30\n${a},5,60`)).toEqual([undefined, "twice", undefined]);
  });
});
