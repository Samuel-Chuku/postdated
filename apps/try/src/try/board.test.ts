import { expect, test } from "vitest";
import type { Session } from "../lib/session.ts";
import { attemptsOn, boardOf } from "./board.ts";

const DAY = 4;
const START = 1_000;
const session: Session = {
  progress: {},
  cheque: { id: "1", amount: "1200", due: START + 30 * DAY, days: 30, memo: "", hash: "w", writtenAt: 0 },
  team: [
    { id: "1", to: "receiver", amount: "1200", days: 30, memo: "" },
    { id: "2", to: "receiver", amount: "350", days: 60, memo: "" },
    { id: "3", to: "saver", amount: "450", days: 90, memo: "" },
  ],
};
const at = (day: number, s = session) => boardOf(s, START + day * DAY, DAY);

test("each cheque counts to its own date", () => {
  expect(at(45).map((c) => [c.day, c.state])).toEqual([[30, "due"], [45, "open"], [45, "open"]]);
});
test("a story of one cheque has no board", () => {
  expect(boardOf({ ...session, team: undefined }, START, DAY)).toEqual([]);
});
test("the story's cheque takes its state from the story, the others from their own record", () => {
  const s: Session = { ...session, cash: { cash: { hash: "c", amount: "1190" } }, team: session.team!.map((c) => (c.id === "2" ? { ...c, closed: { hash: "p", holder: "receiver" as const } } : c)) };
  const [one, two, three] = at(10, s);
  expect([one!.sold, one!.soldFor, one!.payTx]).toEqual([true, 1190n, "c"]);
  expect([two!.state, two!.payTx]).toEqual(["paid", "p"]);
  expect([three!.state, three!.sold]).toEqual(["open", false]);
});
test("only moves the contract refuses are offered", () => {
  const [one, two, three] = at(10);
  expect(attemptsOn(one!)).toEqual(["asSaver", "early"]);
  expect(attemptsOn(two!)).toEqual(["takeback", "asSaver", "early"]);
  expect(attemptsOn(three!)).toEqual(["takeback", "asReceiver", "early"]);
  expect(attemptsOn({ ...two!, sold: true })).toEqual(["takeback", "again", "early"]);
  // Once due, settling works for anyone, so it is no longer an attempt.
  expect(attemptsOn({ ...two!, state: "due" })).toEqual(["takeback"]);
  expect(attemptsOn({ ...two!, state: "paid" })).toEqual(["twice"]);
});
