import { describe, expect, it } from "vitest";
import { agentRecord, type AgentEvent } from "../src/agent.ts";

const status = (ledger: number, s: number): AgentEvent => ({ kind: "status", status: s, tx: `s${ledger}`, ledger, at: ledger * 5 });
const move = (ledger: number, kind: "park" | "unpark", amount: bigint, byGuardian = true): AgentEvent => ({ kind, amount, byGuardian, tx: `${kind}${ledger}`, ledger, at: ledger * 5 });

describe("agentRecord", () => {
  it("pairs a pause with the withdrawal, the restart and the next loan", () => {
    const { drills, moves } = agentRecord([move(1, "park", 50n), status(10, 2), move(11, "unpark", 50n), status(20, 0), move(21, "park", 40n)]);
    expect(drills).toHaveLength(1);
    expect(drills[0]).toMatchObject({ ice: { ledger: 10 }, back: { ledger: 11, amount: 50n, byGuardian: true }, over: { ledger: 20 }, lent: { ledger: 21, amount: 40n } });
    expect(moves.map((m) => m.tx)).toEqual(["park1"]);
  });

  it("puts the newest first, whatever order the events came in", () => {
    const { drills } = agentRecord([move(31, "unpark", 5n), status(30, 2), status(20, 0), move(11, "unpark", 5n), status(10, 2)]);
    expect(drills.map((d) => d.ice.ledger)).toEqual([30, 10]);
    expect(drills[0]!.over).toBeUndefined();
  });

  it("adds up several withdrawals and keeps the time of the first", () => {
    const { drills } = agentRecord([status(10, 2), move(11, "unpark", 30n), move(12, "unpark", 20n)]);
    expect(drills[0]!.back).toMatchObject({ ledger: 11, amount: 50n });
  });

  it("counts ice then frozen as one pause, and shows one with nothing lent", () => {
    const { drills } = agentRecord([status(10, 2), status(12, 4), status(20, 0)]);
    expect(drills).toHaveLength(1);
    expect(drills[0]!.back).toBeUndefined();
  });

  it("leaves a much later loan out of the drill", () => {
    const { drills, moves } = agentRecord([status(10, 2), status(20, 0), move(500, "park", 5n)]);
    expect(drills[0]!.lent).toBeUndefined();
    expect(moves).toHaveLength(1);
  });

  it("handles a withdrawal in the same ledger as the pause", () => {
    expect(agentRecord([move(10, "unpark", 5n), status(10, 2)]).drills[0]!.back?.ledger).toBe(10);
  });
});
