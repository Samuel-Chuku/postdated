import { nativeToScVal, scValToNative, xdr } from "@stellar/stellar-sdk";
import { expect, test } from "vitest";
import dep from "../../../deployments/testnet.json" with { type: "json" };
import { Postdated, Status, type Cheque } from "../src/client.ts";
import { networkFrom } from "../src/network.ts";

const HOLDER = "GBFPKBIG6NHXVZY32ZYPMXYXYRRV4UBW2XSF5SG5J2XPEKYLNRZQBQJX";
/** The entry the RPC returns for a stored cheque: a struct is a map with its field names in order. */
const entry = (id: bigint) => {
  const fields: [string, xdr.ScVal][] = [
    ["amount", nativeToScVal(id * 10n, { type: "i128" })],
    ["due", nativeToScVal(99n, { type: "u64" })],
    ["holder", nativeToScVal(HOLDER, { type: "address" })],
    ["id", nativeToScVal(id, { type: "u64" })],
    ["memo", nativeToScVal("memo")],
    ["payer", nativeToScVal(HOLDER, { type: "address" })],
    ["status", nativeToScVal(Status.Settled, { type: "u32" })],
  ];
  const val = xdr.ScVal.scvMap(fields.map(([k, v]) => new xdr.ScMapEntry({ key: nativeToScVal(k, { type: "symbol" }), val: v })));
  return { val: { contractData: () => ({ val: () => val }) } };
};

/** A client whose RPC holds these cheques; counts each kind of read. */
function client(stored: bigint[]) {
  const pd = new Postdated(networkFrom(dep as never));
  const calls: number[] = [];
  const single: bigint[] = [];
  pd.server.getLedgerEntries = (async (...keys: xdr.LedgerKey[]) => {
    calls.push(keys.length);
    const ids = keys.map((k) => BigInt((scValToNative(k.contractData().key()) as [string, bigint])[1]));
    // The RPC doesn't promise the order asked for.
    return { entries: ids.filter((id) => stored.includes(id)).reverse().map(entry) };
  }) as never;
  pd.getCheque = async (id) => {
    single.push(id);
    return { id } as Cheque;
  };
  return { pd, calls, single };
}

test("many cheques take one request and come back in the order asked", async () => {
  const { pd, calls, single } = client([5n, 6n, 7n]);
  const got = await pd.getCheques([7n, 5n, 6n]);
  expect(got.map((c) => c.id)).toEqual([7n, 5n, 6n]);
  expect(got[0]).toEqual({ amount: 70n, due: 99n, holder: HOLDER, id: 7n, memo: "memo", payer: HOLDER, status: Status.Settled });
  expect(calls).toEqual([3]);
  expect(single).toEqual([]);
});
test("a cheque missing from the answer is read by itself", async () => {
  const { pd, single } = client([5n]);
  expect((await pd.getCheques([5n, 6n])).map((c) => c.id)).toEqual([5n, 6n]);
  expect(single).toEqual([6n]);
});
test("more than 200 cheques are split across requests, and none makes no request", async () => {
  const ids = Array.from({ length: 201 }, (_, i) => BigInt(i));
  const { pd, calls } = client(ids);
  expect(await pd.getCheques(ids)).toHaveLength(201);
  expect(await pd.getCheques([])).toEqual([]);
  expect(calls).toEqual([200, 1]);
});
