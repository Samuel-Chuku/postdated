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





/**
 * One cheque counted against the 24-hour limit.
 */
export interface Spend {
  amount: i128;
  at: u64;
}


export interface Limits {
  max_balance: i128;
  max_cheques_a_day: u32;
  max_days: u64;
  max_memo: u32;
  max_per_cheque: i128;
  max_per_day: i128;
}





export interface Allowance {
  agent: string;
  /**
 * USDC still here for the agent to write cheques with.
 */
balance: i128;
  closed: boolean;
  /**
 * The agent can write until this moment, in seconds.
 */
expires: u64;
  owner: string;
  per_cheque: i128;
  per_day: i128;
  /**
 * The last 24 hours' cheques, as of the last write.
 */
recent: Array<Spend>;
}



export const AllowanceError = {
  1: {message:"NotFound"},
  2: {message:"InvalidAmount"},
  3: {message:"InvalidLimit"},
  4: {message:"InvalidExpiry"},
  5: {message:"InvalidAgent"},
  6: {message:"BalanceTooLarge"},
  7: {message:"Closed"},
  8: {message:"Expired"},
  9: {message:"OverChequeLimit"},
  10: {message:"OverDayLimit"},
  11: {message:"TooManyCheques"},
  12: {message:"NotEnoughLeft"},
  13: {message:"MemoTooLong"},
  14: {message:"InvalidRecipient"},
  15: {message:"DueTooSoon"},
  16: {message:"DueTooFar"},
  17: {message:"WriteFailed"},
  18: {message:"NotReturned"}
}

export interface Client {
  /**
   * Construct and simulate a get transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  get: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Allowance>>>

  /**
   * Construct and simulate a open transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Puts `amount` in and lets `agent` write cheques with it until `expires`. Returns the new id.
   */
  open: ({owner, agent, per_cheque, per_day, expires, amount}: {owner: string, agent: string, per_cheque: i128, per_day: i128, expires: u64, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a close transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The owner stops the agent for good and takes back what's left. Cheques already written stay
   * written. Works after the end date too.
   */
  close: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a write transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The agent writes a cheque with the allowance's money. The only thing its key can do here.
   */
  write: ({id, to, amount, due, memo}: {id: u64, to: string, amount: i128, due: u64, memo: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a cheque transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  cheque: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a limits transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  limits: (options?: MethodOptions) => Promise<AssembledTransaction<Limits>>

  /**
   * Construct and simulate a top_up transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The owner adds money. The limits and the end date stay as they were.
   */
  top_up: ({id, amount}: {id: u64, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a reclaim transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Sends the owner the money of a cheque its holder returned, once. Anyone may call it. It never
   * goes back to the agent.
   */
  reclaim: ({cheque}: {cheque: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a available transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The largest cheque the agent could write right now. 0 once closed or over.
   */
  available: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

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
      new ContractSpec([ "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",
        "AAAAAAAAAIJUaGUgb3duZXIgc3RvcHMgdGhlIGFnZW50IGZvciBnb29kIGFuZCB0YWtlcyBiYWNrIHdoYXQncyBsZWZ0LiBDaGVxdWVzIGFscmVhZHkgd3JpdHRlbiBzdGF5CndyaXR0ZW4uIFdvcmtzIGFmdGVyIHRoZSBlbmQgZGF0ZSB0b28uAAAAAAAFY2xvc2UAAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPpAAAACwAAB9AAAAAOQWxsb3dhbmNlRXJyb3IAAA==",
        "AAAAAAAAAFlUaGUgYWdlbnQgd3JpdGVzIGEgY2hlcXVlIHdpdGggdGhlIGFsbG93YW5jZSdzIG1vbmV5LiBUaGUgb25seSB0aGluZyBpdHMga2V5IGNhbiBkbyBoZXJlLgAAAAAAAAV3cml0ZQAAAAAAAAUAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAJ0bwAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAANkdWUAAAAABgAAAAAAAAAEbWVtbwAAABAAAAABAAAD6QAAAAYAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAAAAAAAGY2hlcXVlAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAAAAAAAGbGltaXRzAAAAAAAAAAAAAQAAB9AAAAAGTGltaXRzAAA=",
        "AAAAAAAAAERUaGUgb3duZXIgYWRkcyBtb25leS4gVGhlIGxpbWl0cyBhbmQgdGhlIGVuZCBkYXRlIHN0YXkgYXMgdGhleSB3ZXJlLgAAAAZ0b3BfdXAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAD6QAAAAIAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAHVTZW5kcyB0aGUgb3duZXIgdGhlIG1vbmV5IG9mIGEgY2hlcXVlIGl0cyBob2xkZXIgcmV0dXJuZWQsIG9uY2UuIEFueW9uZSBtYXkgY2FsbCBpdC4gSXQgbmV2ZXIKZ29lcyBiYWNrIHRvIHRoZSBhZ2VudC4AAAAAAAAHcmVjbGFpbQAAAAABAAAAAAAAAAZjaGVxdWUAAAAAAAYAAAABAAAD6QAAAAsAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAEpUaGUgbGFyZ2VzdCBjaGVxdWUgdGhlIGFnZW50IGNvdWxkIHdyaXRlIHJpZ2h0IG5vdy4gMCBvbmNlIGNsb3NlZCBvciBvdmVyLgAAAAAACWF2YWlsYWJsZQAAAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+kAAAALAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAACpgY2hlcXVlYCBhbmQgaXRzIGFzc2V0IGFyZSBmaXhlZCBmb3IgbGlmZS4AAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAAAQAAAAAAAAAGY2hlcXVlAAAAAAATAAAAAA==" ]),
      options
    )
  }
  public readonly fromJSON = {
    get: this.txFromJSON<Result<Allowance>>,
        open: this.txFromJSON<Result<u64>>,
        close: this.txFromJSON<Result<i128>>,
        write: this.txFromJSON<Result<u64>>,
        cheque: this.txFromJSON<string>,
        limits: this.txFromJSON<Limits>,
        top_up: this.txFromJSON<Result<void>>,
        reclaim: this.txFromJSON<Result<i128>>,
        available: this.txFromJSON<Result<i128>>
  }
}