import { Keypair } from "@postdated/sdk";
import { expect, it } from "vitest";
import { agentIn, least, refundable } from "./allow.ts";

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
