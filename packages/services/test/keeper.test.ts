import { Keypair, PostdatedError, Status, type Postdated } from "@postdated/sdk";
import { describe, expect, it } from "vitest";
import { holderKey, keeperKey } from "../src/house.ts";
import { Keeper } from "../src/keeper.ts";
import { afterFailure, GRACE_SECONDS, MAX_CHECKS, MAX_SENDS, MAX_TRIES, readyToSettle, track } from "../src/keeper-rules.ts";

const POOL = "CPOOL";

/** A chain with these cheques, all due at 100. */
function chain(cheques: { id: bigint; holder: string; status?: Status }[], settle?: (id: bigint) => void) {
  const state = new Map(cheques.map((c) => [c.id, { status: Status.Open, ...c }]));
  const calls = { settled: [] as bigint[], sweeps: 0, now: 0, reads: [] as (string | undefined)[] };
  const pd = {
    net: { contracts: { pool: POOL } },
    accountExists: async () => true,
    chainTime: async () => calls.now,
    chequeEvents: async (cursor?: string) => {
      calls.reads.push(cursor);
      return { written: cursor ? [] : cheques.map((c) => ({ id: c.id, due: 100 })), closed: [], cursor: "1", caughtUp: true };
    },
    getCheque: async (id: bigint) => state.get(id)!,
    settle: async (_: Keypair, id: bigint) => {
      calls.settled.push(id);
      settle?.(id);
      state.get(id)!.status = Status.Settled;
      return { hash: "h", value: undefined };
    },
    settleDue: async () => {
      calls.sweeps++;
      for (const c of state.values()) if (c.holder === POOL) c.status = Status.Settled;
      return { hash: "h", value: 1 };
    },
  };
  return { pd: pd as unknown as Postdated, calls };
}

describe("keeper rules", () => {
  it("leaves a cheque alone until a minute after its due date", () => {
    const c = track(1n, 100);
    expect(readyToSettle([c], 100 + GRACE_SECONDS - 1)).toEqual([]);
    expect(readyToSettle([c], 100 + GRACE_SECONDS)).toEqual([c]);
  });

  it("looks at a bounded number a pass, longest overdue first", () => {
    const list = Array.from({ length: 50 }, (_, i) => track(BigInt(i), 100 - i));
    const ready = readyToSettle(list, 10_000);
    expect(ready).toHaveLength(MAX_CHECKS);
    expect(ready[0]!.id).toBe(49n);
  });

  it("waits longer after each failure, then leaves the cheque for a person", () => {
    let c = track(1n, 100);
    const waits: number[] = [];
    for (;;) {
      const next = afterFailure(c, 1000);
      if (!next) break;
      waits.push(next.next - 1000);
      c = next;
    }
    expect(waits).toEqual([60, 120, 240, 480, 960]);
    expect(waits).toHaveLength(MAX_TRIES - 1);
  });
});

describe("keeper", () => {
  it("settles a person's cheque once, and the pool's through the pool", async () => {
    const { pd, calls } = chain([{ id: 1n, holder: "GADA" }, { id: 2n, holder: POOL }, { id: 3n, holder: "GBOB", status: Status.Released }]);
    const k = new Keeper(pd, Keypair.random());
    calls.now = 100;
    await k.once();
    expect(calls.settled).toEqual([]);
    calls.now = 160;
    await k.once();
    await k.once();
    expect(calls.settled).toEqual([1n]);
    expect(calls.sweeps).toBe(1);
    expect(k.waiting).toBe(0);
    expect(calls.reads).toEqual([undefined, "1", "1"]);
  });

  it("sends at most five settles a pass", async () => {
    const { pd, calls } = chain(Array.from({ length: 12 }, (_, i) => ({ id: BigInt(i + 1), holder: "GADA" })));
    calls.now = 1000;
    await new Keeper(pd, Keypair.random()).once();
    expect(calls.settled).toHaveLength(MAX_SENDS);
  });

  it("treats a cheque someone else settled first as done, and one that can't be paid as a retry", async () => {
    const { pd, calls } = chain([{ id: 1n, holder: "GADA" }, { id: 2n, holder: "GBOB" }], (id) => {
      throw id === 1n ? new PostdatedError("no", "contract", "cheque", undefined, "NotOpen") : new Error("no trustline at https://rpc.example/key123");
    });
    const k = new Keeper(pd, Keypair.random());
    calls.now = 1000;
    await k.once();
    const failed = k.log.latest().filter((e) => e.kind === "failed");
    expect(failed).toHaveLength(1);
    expect(failed[0]!.text).toBe("cheque 2: no trustline at <url>");
    calls.now = 1030;
    calls.settled.length = 0;
    await k.once();
    expect(calls.settled).not.toContain(2n);
  });

  it("sends from its own account", () => {
    const house = Keypair.random();
    expect(new Set([house, holderKey(house), keeperKey(house)].map((k) => k.publicKey())).size).toBe(3);
  });
});
