import { Keypair, type AllowanceEvent } from "@postdated/sdk";
import { expect, it } from "vitest";
import { DAY, agentIn, least, leftToday, refundable, tell } from "./allow.ts";

it("reads the agent from a link, and ignores anything that isn't an account", () => {
  const a = Keypair.random().publicKey();
  expect(agentIn(`#agent=${a}`)).toBe(a);
  for (const h of ["", "#agent=", `#agent=${a.slice(1)}`, "#agent=<script>", `#to=${a}`]) expect(agentIn(h)).toBeUndefined();
});

it("counts what the old allowance gives back", () => {
  expect(refundable(500n, 900n)).toBe(1400n);
  expect(refundable(500n)).toBe(500n);
});

it("follows a cheque the agent wrote meanwhile, only when the owner kept the amount", () => {
  expect(least(900n, 850n, 900n)).toBe(850n);
  expect(least(300n, 850n, 900n)).toBe(300n);
  expect(least(900n, 0n, 900n)).toBe(900n);
});

it("counts only the last 24 hours against the day's limit", () => {
  const recent = [{ at: 1_000n, amount: 40n }, { at: BigInt(DAY), amount: 60n }];
  expect(leftToday({ per_day: 250n, recent }, DAY + 500)).toBe(150n);
  expect(leftToday({ per_day: 250n, recent }, DAY + 1_000)).toBe(190n);
  expect(leftToday({ per_day: 50n, recent }, DAY)).toBe(0n);
});

it("tells a change of limits as one line, and a stop as a stop", () => {
  const base = { tx: "", amount: 1n };
  const opened = (allowance: bigint, at: number): AllowanceEvent => ({ ...base, allowance, at, kind: "opened", perCheque: 1n, perDay: 1n });
  const closed = (allowance: bigint, at: number): AllowanceEvent => ({ ...base, allowance, at, kind: "closed" });
  const told = tell([opened(1n, 0), closed(1n, 100), opened(2n, 110), closed(2n, 200), opened(3n, 9_000)]);
  expect(told.map((e) => [e.kind, e.allowance, !!e.changed])).toEqual([
    ["opened", 3n, false],
    ["closed", 2n, false],
    ["opened", 2n, true],
    ["opened", 1n, false],
  ]);
});
