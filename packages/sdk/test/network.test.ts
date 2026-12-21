import { describe, expect, it } from "vitest";
import dep from "../../../deployments/testnet.json" with { type: "json" };
import { networkFrom, txUrl } from "../src/network.ts";

describe("network from the deployments registry", () => {
  it("reads every contract id, the asset and the demo clock", () => {
    const net = networkFrom(dep);
    expect(net.daySeconds).toBe(dep.day_seconds);
    expect(net.contracts.cheque).toBe(dep.contracts.cheque.id);
    expect(net.usdc.code).toBe("USDC");
    expect(net.friendbotUrl).toMatch(/friendbot/);
    expect(txUrl(net, "ab")).toBe("https://stellar.expert/explorer/testnet/tx/ab");
  });
  it("refuses a registry with a missing contract", () => {
    const broken = structuredClone(dep) as typeof dep;
    (broken.contracts.pool as { id: string }).id = "";
    expect(() => networkFrom(broken)).toThrow(/pool is not deployed/);
  });
});
