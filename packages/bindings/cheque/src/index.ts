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





export interface Cheque {
  amount: i128;
  due: u64;
  holder: string;
  id: u64;
  memo: string;
  payer: string;
  status: Status;
}

export enum Status {
  Open = 0,
  Settled = 1,
  Released = 2,
}




export const ChequeError = {
  1: {message:"InvalidAmount"},
  2: {message:"DueTooSoon"},
  3: {message:"DueTooFar"},
  4: {message:"NotFound"},
  5: {message:"NotHolder"},
  6: {message:"NotOpen"},
  7: {message:"NotDue"},
  8: {message:"PastDue"},
  9: {message:"InvalidRecipient"}
}


export interface Client {
  /**
   * Construct and simulate a get transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Cheque>>>

  /**
   * Construct and simulate a asset transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The asset every cheque is written in, fixed at deploy. The pool checks it matches its own.
   */
  asset: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a write transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Locks exactly `amount` from the payer for `to`, payable from `due`. Returns the new id.
   */
  write: ({payer, to, amount, due, memo}: {payer: string, to: string, amount: i128, due: u64, memo: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a settle transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Anyone may settle a due cheque; it always pays the current holder, once.
   */
  settle: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a release transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Only the holder can hand the money back to the payer, and only before the due date.
   * There is no cancel: a payer calling this gets `NotHolder`.
   */
  release: ({id, holder}: {id: u64, holder: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a transfer transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The holder passes the cheque on before its due date.
   */
  transfer: ({id, from, to}: {id: u64, from: string, to: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {asset, day_seconds, min_lead_days, max_term_days}: {asset: string, day_seconds: u64, min_lead_days: u32, max_term_days: u32},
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
    return ContractClient.deploy({asset, day_seconds, min_lead_days, max_term_days}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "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" ]),
      options
    )
  }
  public readonly fromJSON = {
    get: this.txFromJSON<Result<Cheque>>,
        asset: this.txFromJSON<string>,
        write: this.txFromJSON<Result<u64>>,
        settle: this.txFromJSON<Result<void>>,
        release: this.txFromJSON<Result<void>>,
        transfer: this.txFromJSON<Result<void>>
  }
}