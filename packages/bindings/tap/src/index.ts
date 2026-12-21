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





export const TapError = {
  1: {message:"AlreadyClaimed"},
  2: {message:"Empty"},
  3: {message:"DailyCapReached"},
  4: {message:"NotAdmin"}
}

export interface Client {
  /**
   * Construct and simulate a claim transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pays the grant to `to`, once per address, within today's cap.
   */
  claim: ({to}: {to: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a grant transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  grant: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a daily_cap transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  daily_cap: (options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a has_claimed transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  has_claimed: ({who}: {who: string}, options?: MethodOptions) => Promise<AssembledTransaction<boolean>>

  /**
   * Construct and simulate a set_daily_cap transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Admin only. A cap of 0 stops all claims.
   */
  set_daily_cap: ({cap}: {cap: i128}, options?: MethodOptions) => Promise<AssembledTransaction<null>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin, asset, grant, daily_cap}: {admin: string, asset: string, grant: i128, daily_cap: i128},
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
    return ContractClient.deploy({admin, asset, grant, daily_cap}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAABQAAAAAAAAAAAAAAB0NsYWltZWQAAAAAAQAAAAdjbGFpbWVkAAAAAAIAAAAAAAAAAnRvAAAAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABAAAAAAAAAAAAAAACFRhcEVycm9yAAAABAAAAAAAAAAOQWxyZWFkeUNsYWltZWQAAAAAAAEAAAAAAAAABUVtcHR5AAAAAAAAAgAAAAAAAAAPRGFpbHlDYXBSZWFjaGVkAAAAAAMAAAAAAAAACE5vdEFkbWluAAAABA==",
        "AAAAAAAAAD1QYXlzIHRoZSBncmFudCB0byBgdG9gLCBvbmNlIHBlciBhZGRyZXNzLCB3aXRoaW4gdG9kYXkncyBjYXAuAAAAAAAABWNsYWltAAAAAAAAAQAAAAAAAAACdG8AAAAAABMAAAABAAAD6QAAAAsAAAfQAAAACFRhcEVycm9y",
        "AAAAAAAAAAAAAAAFZ3JhbnQAAAAAAAAAAAAAAQAAAAs=",
        "AAAAAAAAAAAAAAAJZGFpbHlfY2FwAAAAAAAAAAAAAAEAAAAL",
        "AAAAAAAAAAAAAAALaGFzX2NsYWltZWQAAAAAAQAAAAAAAAADd2hvAAAAABMAAAABAAAAAQ==",
        "AAAAAAAAAAAAAAANX19jb25zdHJ1Y3RvcgAAAAAAAAQAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAFYXNzZXQAAAAAAAATAAAAAAAAAAVncmFudAAAAAAAAAsAAAAAAAAACWRhaWx5X2NhcAAAAAAAAAsAAAAA",
        "AAAAAAAAAChBZG1pbiBvbmx5LiBBIGNhcCBvZiAwIHN0b3BzIGFsbCBjbGFpbXMuAAAADXNldF9kYWlseV9jYXAAAAAAAAABAAAAAAAAAANjYXAAAAAACwAAAAA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    claim: this.txFromJSON<Result<i128>>,
        grant: this.txFromJSON<i128>,
        daily_cap: this.txFromJSON<i128>,
        has_claimed: this.txFromJSON<boolean>,
        set_daily_cap: this.txFromJSON<null>
  }
}