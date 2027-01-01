import { Buffer } from "buffer";
import { Address } from "@stellar/stellar-sdk";
import {
  AssembledTransaction,
  Client as ContractClient,
  ClientOptions as ContractClientOptions,
  MethodOptions,
  Result,
  Spec as ContractSpec,
} from "@stellar/stellar-sdk/contract";
import type {
  u32,
  i32,
  u64,
  i64,
  u128,
  i128,
  u256,
  i256,
  Option,
  Timepoint,
  Duration,
} from "@stellar/stellar-sdk/contract";
export * from "@stellar/stellar-sdk";
export * as contract from "@stellar/stellar-sdk/contract";
export * as rpc from "@stellar/stellar-sdk/rpc";

if (typeof window !== "undefined") {
  //@ts-ignore Buffer exists
  window.Buffer = window.Buffer || Buffer;
}





export interface Tab {
  /**
 * USDC locked when it was opened.
 */
amount: i128;
  closed: boolean;
  id: u64;
  /**
 * The ed25519 key that signs the running totals.
 */
key: Buffer;
  /**
 * The payer is leaving: after this moment anyone can send the rest back. 0 if it isn't.
 */
leaves: u64;
  memo: string;
  /**
 * Gets back what the service didn't earn.
 */
payer: string;
  /**
 * What the service has collected so far.
 */
taken: i128;
  /**
 * The service. Only it is ever paid from this tab.
 */
to: string;
}


/**
 * A running total and the payer's signature over it.
 */
export interface Signed {
  signature: Buffer;
  total: i128;
}




export const TabError = {
  1: {message:"NotFound"},
  2: {message:"InvalidAmount"},
  3: {message:"InvalidRecipient"},
  4: {message:"InvalidTotal"},
  5: {message:"Closed"}
}


export interface Client {
  /**
   * Construct and simulate a get transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Tab>>>

  /**
   * Construct and simulate a open transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Locks `amount` for `to`. `key` signs the running totals. Returns the tab's id.
   */
  open: ({payer, key, to, amount, memo}: {payer: string, key: Buffer, to: string, amount: i128, memo: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a asset transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  asset: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a close transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The service collects its last total, if it has one to collect, and the rest goes back to the
   * payer. Once the payer's waiting period is over, anyone may do it. Returns what went back.
   */
  close: ({id, last}: {id: u64, last: Option<Signed>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a leave transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The payer wants the rest back. The service can still collect until the returned moment, and
   * asking again doesn't move it.
   */
  leave: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a notice transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  notice: (options?: MethodOptions) => Promise<AssembledTransaction<u64>>

  /**
   * Construct and simulate a collect transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pays the service up to the signed total, less what it already collected. Anyone may send it,
   * and the same one twice pays nothing. Returns what was paid.
   */
  collect: ({id, last}: {id: u64, last: Signed}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a message transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The bytes the payer's key signs for this total.
   */
  message: ({id, total}: {id: u64, total: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Buffer>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {asset, notice}: {asset: string, notice: u64},
    /** Options for initializing a Client as well as for calling a method, with extras specific to deploying. */
    options: MethodOptions &
      Omit<ContractClientOptions, "contractId"> & {
        /** The hash of the Wasm blob, which must already be installed on-chain. */
        wasmHash: Buffer | string;
        /** Salt used to generate the contract's ID. Passed through to {@link Operation.createCustomContract}. Default: random. */
        salt?: Buffer | Uint8Array;
        /** The format used to decode `wasmHash`, if it's provided as a string. */
        format?: "hex" | "base64";
      }
  ): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy({asset, notice}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAAA1RhYgAAAAAJAAAAH1VTREMgbG9ja2VkIHdoZW4gaXQgd2FzIG9wZW5lZC4AAAAABmFtb3VudAAAAAAACwAAAAAAAAAGY2xvc2VkAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAC5UaGUgZWQyNTUxOSBrZXkgdGhhdCBzaWducyB0aGUgcnVubmluZyB0b3RhbHMuAAAAAAADa2V5AAAAA+4AAAAgAAAAVVRoZSBwYXllciBpcyBsZWF2aW5nOiBhZnRlciB0aGlzIG1vbWVudCBhbnlvbmUgY2FuIHNlbmQgdGhlIHJlc3QgYmFjay4gMCBpZiBpdCBpc24ndC4AAAAAAAAGbGVhdmVzAAAAAAAGAAAAAAAAAARtZW1vAAAAEAAAACdHZXRzIGJhY2sgd2hhdCB0aGUgc2VydmljZSBkaWRuJ3QgZWFybi4AAAAABXBheWVyAAAAAAAAEwAAACZXaGF0IHRoZSBzZXJ2aWNlIGhhcyBjb2xsZWN0ZWQgc28gZmFyLgAAAAAABXRha2VuAAAAAAAACwAAADBUaGUgc2VydmljZS4gT25seSBpdCBpcyBldmVyIHBhaWQgZnJvbSB0aGlzIHRhYi4AAAACdG8AAAAAABM=",
        "AAAAAQAAADJBIHJ1bm5pbmcgdG90YWwgYW5kIHRoZSBwYXllcidzIHNpZ25hdHVyZSBvdmVyIGl0LgAAAAAAAAAAAAZTaWduZWQAAAAAAAIAAAAAAAAACXNpZ25hdHVyZQAAAAAAA+4AAABAAAAAAAAAAAV0b3RhbAAAAAAAAAs=",
        "AAAABQAAAAAAAAAAAAAABkNsb3NlZAAAAAAAAQAAAAZjbG9zZWQAAAAAAAMAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAFdG90YWwAAAAAAAALAAAAAAAAAAAAAAAIcmV0dXJuZWQAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAABk9wZW5lZAAAAAAAAQAAAAZvcGVuZWQAAAAAAAQAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAFcGF5ZXIAAAAAAAATAAAAAAAAAAAAAAACdG8AAAAAABMAAAAAAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAAAg==",
        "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" ]),
      options
    )
  }
  public readonly fromJSON = {
    get: this.txFromJSON<Result<Tab>>,
        open: this.txFromJSON<Result<u64>>,
        asset: this.txFromJSON<string>,
        close: this.txFromJSON<Result<i128>>,
        leave: this.txFromJSON<Result<u64>>,
        notice: this.txFromJSON<u64>,
        collect: this.txFromJSON<Result<i128>>,
        message: this.txFromJSON<Buffer>
  }
}