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





export interface Limits {
  max_memo: u32;
  max_payment: i128;
  max_payments: u32;
  max_total: i128;
}


export interface Payment {
  amount: i128;
  due: u64;
  memo: string;
  to: string;
}

export const BatchError = {
  1: {message:"NoPayments"},
  2: {message:"TooManyPayments"},
  3: {message:"InvalidAmount"},
  4: {message:"PaymentTooLarge"},
  5: {message:"TotalTooLarge"},
  6: {message:"TotalMismatch"},
  7: {message:"MemoTooLong"},
  8: {message:"InvalidRecipient"},
  9: {message:"DueTooSoon"},
  10: {message:"DueTooFar"},
  11: {message:"WriteFailed"}
}

export interface Client {
  /**
   * Construct and simulate a cheque transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  cheque: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a limits transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  limits: (options?: MethodOptions) => Promise<AssembledTransaction<Limits>>

  /**
   * Construct and simulate a write_all transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Writes one cheque per payment and returns their ids in the same order. `total` is the sum the
   * payer agrees to lock. Every limit is checked before the first cheque; any refusal undoes them all.
   */
  write_all: ({payer, payments, total}: {payer: string, payments: Array<Payment>, total: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Array<u64>>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {cheque}: {cheque: string},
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
    return ContractClient.deploy({cheque}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAAAAAAAAAAAABkxpbWl0cwAAAAAABAAAAAAAAAAIbWF4X21lbW8AAAAEAAAAAAAAAAttYXhfcGF5bWVudAAAAAALAAAAAAAAAAxtYXhfcGF5bWVudHMAAAAEAAAAAAAAAAltYXhfdG90YWwAAAAAAAAL",
        "AAAAAQAAAAAAAAAAAAAAB1BheW1lbnQAAAAABAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAANkdWUAAAAABgAAAAAAAAAEbWVtbwAAABAAAAAAAAAAAnRvAAAAAAAT",
        "AAAABAAAAAAAAAAAAAAACkJhdGNoRXJyb3IAAAAAAAsAAAAAAAAACk5vUGF5bWVudHMAAAAAAAEAAAAAAAAAD1Rvb01hbnlQYXltZW50cwAAAAACAAAAAAAAAA1JbnZhbGlkQW1vdW50AAAAAAAAAwAAAAAAAAAPUGF5bWVudFRvb0xhcmdlAAAAAAQAAAAAAAAADVRvdGFsVG9vTGFyZ2UAAAAAAAAFAAAAAAAAAA1Ub3RhbE1pc21hdGNoAAAAAAAABgAAAAAAAAALTWVtb1Rvb0xvbmcAAAAABwAAAAAAAAAQSW52YWxpZFJlY2lwaWVudAAAAAgAAAAAAAAACkR1ZVRvb1Nvb24AAAAAAAkAAAAAAAAACUR1ZVRvb0ZhcgAAAAAAAAoAAAAAAAAAC1dyaXRlRmFpbGVkAAAAAAs=",
        "AAAAAAAAAAAAAAAGY2hlcXVlAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAAAAAAAGbGltaXRzAAAAAAAAAAAAAQAAB9AAAAAGTGltaXRzAAA=",
        "AAAAAAAAAMBXcml0ZXMgb25lIGNoZXF1ZSBwZXIgcGF5bWVudCBhbmQgcmV0dXJucyB0aGVpciBpZHMgaW4gdGhlIHNhbWUgb3JkZXIuIGB0b3RhbGAgaXMgdGhlIHN1bSB0aGUKcGF5ZXIgYWdyZWVzIHRvIGxvY2suIEV2ZXJ5IGxpbWl0IGlzIGNoZWNrZWQgYmVmb3JlIHRoZSBmaXJzdCBjaGVxdWU7IGFueSByZWZ1c2FsIHVuZG9lcyB0aGVtIGFsbC4AAAAJd3JpdGVfYWxsAAAAAAAAAwAAAAAAAAAFcGF5ZXIAAAAAAAATAAAAAAAAAAhwYXltZW50cwAAA+oAAAfQAAAAB1BheW1lbnQAAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAABAAAD6QAAA+oAAAAGAAAH0AAAAApCYXRjaEVycm9yAAA=",
        "AAAAAAAAABtgY2hlcXVlYCBpcyBmaXhlZCBmb3IgbGlmZS4AAAAADV9fY29uc3RydWN0b3IAAAAAAAABAAAAAAAAAAZjaGVxdWUAAAAAABMAAAAA" ]),
      options
    )
  }
  public readonly fromJSON = {
    cheque: this.txFromJSON<string>,
        limits: this.txFromJSON<Limits>,
        write_all: this.txFromJSON<Result<Array<u64>>>
  }
}