import { expect, it, vi } from "vitest";
import { follow } from "../src/follow.ts";

const allowance = (id: bigint, closed: boolean) => ({ id, closed }) as never;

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
