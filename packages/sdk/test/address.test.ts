import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { isAccountId } from "../src/address.ts";

describe("isAccountId", () => {
  it("accepts a real account id, with stray spaces", () => {
    const g = Keypair.random().publicKey();
    expect(isAccountId(g)).toBe(true);
    expect(isAccountId(` ${g} `)).toBe(true);
  });
  it("refuses a broken checksum, a contract id and junk", () => {
    const g = Keypair.random().publicKey();
    const broken = g.slice(0, -1) + (g.endsWith("A") ? "B" : "A");
    expect(isAccountId(broken)).toBe(false);
    expect(isAccountId("CDI66HWGMCB36EYRYCFED4XZUZZRXPPBNAGKIRRPV324Q2LXZET6KFTJ")).toBe(false);
    expect(isAccountId("ada")).toBe(false);
  });
});
