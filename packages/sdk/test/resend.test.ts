import { Keypair, type contract as sc } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import dep from "../../../deployments/testnet.json" with { type: "json" };
import { Postdated } from "../src/client.ts";
import { networkFrom } from "../src/network.ts";
import type { Signer } from "../src/signer.ts";

type Invoke = (contract: "cheque", signer: Signer, build: () => Promise<sc.AssembledTransaction<bigint>>) => Promise<{ value: bigint; hash: string }>;

/** Runs a send whose transactions end with these statuses in turn, and counts how many were built. */
async function run(signer: Signer, statuses: string[]) {
  const pd = new Postdated(networkFrom(dep as never));
  let built = 0;
  const build = async () => {
    const status = statuses[built++];
    return {
      signAndSend: async () => ({ sendTransactionResponse: { hash: `hash${built}` }, getTransactionResponse: { status }, result: 7n }),
    } as unknown as sc.AssembledTransaction<bigint>;
  };
  const sent = await (pd as unknown as { invoke: Invoke }).invoke("cheque", signer, build).catch((e: Error) => e);
  return { sent, built };
}
const key = Keypair.random();
const wallet = { publicKey: () => key.publicKey(), signTransaction: async () => ({ signedTxXdr: "" }) } as unknown as Signer;

test("a transaction that failed on chain is built and sent again", async () => {
  expect(await run(key, ["FAILED", "SUCCESS"])).toEqual({ sent: { value: 7n, hash: "hash2" }, built: 2 });
});
test("it gives up after three failures", async () => {
  const { sent, built } = await run(key, ["FAILED", "FAILED", "FAILED", "SUCCESS"]);
  expect(built).toBe(3);
  expect((sent as Error).message).toContain("failed on chain");
});
test("a transaction that wasn't confirmed in time is never sent again", async () => {
  const { sent, built } = await run(key, ["NOT_FOUND", "SUCCESS"]);
  expect(built).toBe(1);
  expect((sent as Error).message).toContain("not confirmed in time");
});
test("a wallet is asked to sign once", async () => {
  expect((await run(wallet, ["FAILED", "SUCCESS"])).built).toBe(1);
});
