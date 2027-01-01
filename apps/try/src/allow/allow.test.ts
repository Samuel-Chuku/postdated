import { Keypair, type AllowanceEvent, type TabEvent } from "@postdated/sdk";
import { expect, it } from "vitest";
import { DAY, agentIn, foldTabs, lasting, least, leftToday, overOne, past, refundable, tabState, tell } from "./allow.ts";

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

it("tells a request and its answer as one line", () => {
  const base = { tx: "", allowance: 1n };
  const asked = (request: bigint, at: number): AllowanceEvent => ({ ...base, at, kind: "requested", request, count: 2, amount: 30n });
  const told = tell([asked(5n, 1), { ...base, at: 2, kind: "declined", request: 5n, amount: 0n }, asked(6n, 3), asked(7n, 4), { ...base, at: 5, kind: "wrote", cheque: 9n, to: "G", amount: 30n }, { ...base, at: 5, kind: "approved", request: 7n, count: 2, amount: 30n }]);
  expect(told.map((e) => [e.kind, e.count, e.amount])).toEqual([
    ["approved", 2, 30n],
    ["wrote", undefined, 30n],
    ["requested", 2, 30n],
    ["declined", 2, 30n],
  ]);
});

it("finds a payment cut into pieces, whoever else is on the list", () => {
  const pay = (to: string, amount: bigint) => ({ to, amount });
  expect(overOne([pay("A", 60n), pay("B", 100n), pay("A", 41n)], 100n)).toEqual([["A", 101n]]);
  expect(overOne([pay("A", 60n), pay("A", 40n)], 100n)).toEqual([]);
});

it("lists a stopped agent once, and not while it has an allowance", () => {
  const a = (id: number, agent: string, closed: boolean) => ({ id, agent, closed });
  expect(past([a(5, "A", false), a(4, "B", true), a(3, "A", true), a(2, "B", true), a(1, "C", true)]).map((x) => x.id)).toEqual([4, 1]);
});

it("a tab can be brought back once its service's time is over, and not a second before", () => {
  expect(tabState({ closed: false, leaves: 0n }, 100)).toBe("open");
  expect(tabState({ closed: false, leaves: 101n }, 100)).toBe("closing");
  expect(tabState({ closed: false, leaves: 100n }, 100)).toBe("over");
  expect(tabState({ closed: true, leaves: 101n }, 100)).toBe("closed");
});

it("tells a tab as one line with every transaction in it, where its newest one belongs", () => {
  const base = { allowance: 1n, tx: "" };
  const told = tell([
    { ...base, at: 1, kind: "tabOpened", tab: 8n, to: "G", amount: 100n },
    { ...base, at: 2, kind: "wrote", cheque: 3n, to: "G", amount: 5n },
    { ...base, at: 3, kind: "tabOpened", tab: 9n, to: "H", amount: 50n },
    { ...base, at: 9, kind: "tabEnded", tab: 8n, paid: 30n, amount: 70n },
  ]);
  const move = (tab: bigint, at: number, rest: object) => ({ tab, at, tx: `t${at}`, ...rest }) as TabEvent;
  const lines = foldTabs(told, [
    move(8n, 1, { kind: "opened", amount: 100n }),
    move(9n, 3, { kind: "opened", amount: 50n }),
    move(8n, 4, { kind: "collected", amount: 10n }),
    move(9n, 5, { kind: "collected", amount: 2n }),
    move(8n, 6, { kind: "leaving", leaves: 8 }),
    move(8n, 7, { kind: "collected", amount: 20n }),
    move(8n, 9, { kind: "closed", amount: 70n }),
  ]);
  expect(lines.map((e) => (e.kind === "tab" ? [e.tab, e.held, e.paid, e.back, e.moves.map((m) => m.kind).join()] : e.kind))).toEqual([
    [8n, 100n, 30n, 70n, "opened,collected,leaving,collected,closed"],
    [9n, 50n, 2n, undefined, "opened,collected"],
    "wrote",
  ]);
});

it("says how long in the two largest units", () => {
  expect([0, 59, 125, 3_600, 100_000, -5].map((s) => lasting(s, "en"))).toEqual(["0 sec", "59 sec", "2 min 5 sec", "1 hr 0 min", "1 day 3 hr", "0 sec"]);
});
