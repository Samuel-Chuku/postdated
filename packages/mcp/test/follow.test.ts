import { expect, it, vi } from "vitest";
import { PostdatedError } from "@postdated/sdk";
import { follow } from "../src/follow.ts";

const allowance = (id: bigint, closed: boolean, owner = "O") => ({ id, closed, owner, agent: "A" }) as never;

it("keeps an open allowance without looking for others", async () => {
  const findAllowances = vi.fn();
  expect(await follow({ getAllowance: async () => allowance(4n, false), findAllowances }, "A", "O", 4n)()).toBe(4n);
  expect(findAllowances).not.toHaveBeenCalled();
});

it("moves to the one its own owner opened next, and to no one else's", async () => {
  const findAllowances = vi.fn(async () => [allowance(9n, false), allowance(4n, true)]);
  const now = follow({ getAllowance: async (id: bigint) => allowance(id, id === 4n), findAllowances }, "A", "O", 4n);
  expect(await now()).toBe(9n);
  expect(findAllowances).toHaveBeenCalledWith({ agent: "A", owner: "O" });
  expect(await now()).toBe(9n);
  expect(findAllowances).toHaveBeenCalledTimes(1);
});

it("stays on the closed one when there is no other", async () => {
  expect(await follow({ getAllowance: async () => allowance(4n, true), findAllowances: async () => [allowance(4n, true)] }, "A", "O", 4n)()).toBe(4n);
});

it("drops a number from an older contract, whether it is free now or someone else's", async () => {
  const gone = async () => Promise.reject(new PostdatedError("no", "contract", "allowance", 1, "NotFound"));
  for (const getAllowance of [gone, async () => allowance(4n, false, "someone else")]) {
    expect(await follow({ getAllowance, findAllowances: async () => [allowance(2n, false)] }, "A", "O", 4n)()).toBe(2n);
    expect(await follow({ getAllowance, findAllowances: async () => [] }, "A", "O", 4n)()).toBeUndefined();
  }
});

it("passes on a testnet that doesn't answer", async () => {
  const getAllowance = async () => Promise.reject(new PostdatedError("timed out", "network"));
  await expect(follow({ getAllowance, findAllowances: async () => [] }, "A", "O", 4n)()).rejects.toThrow("timed out");
});
