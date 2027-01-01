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
  to: string;
}

export enum Answer {
  Waiting = 0,
  Approved = 1,
  Declined = 2,
}


export interface Limits {
  alone: u64;
  max_balance: i128;
  max_cheques_a_day: u32;
  max_days: u64;
  max_memo: u32;
  max_per_cheque: i128;
  max_per_day: i128;
  request_life: u64;
}




/**
 * One cheque the agent asks for.
 */
export interface Payment {
  amount: i128;
  memo: string;
  /**
 * Seconds from the owner's yes to the due date, so a late yes doesn't make it stale.
 */
term: u64;
  to: string;
}


/**
 * The last list an agent asked its owner to approve. It never changes under the same `id`.
 */
export interface Request {
  answer: Answer;
  at: u64;
  /**
 * Written on the owner's yes, in the list's order.
 */
cheques: Array<u64>;
  id: u64;
  payments: Array<Payment>;
  total: i128;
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
  18: {message:"NotReturned"},
  19: {message:"NeedsApproval"},
  20: {message:"NoPayments"},
  21: {message:"NoRequest"},
  22: {message:"RequestExpired"},
  23: {message:"TotalMismatch"}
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
   * The agent writes a cheque with the allowance's money, without its owner. One an hour, and one
   * person never gets more than one cheque's limit in 24 hours this way; `request` is for the rest.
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
   * Construct and simulate a approve transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The owner says yes to exactly this request: every cheque in it is written, or none. All limits
   * are checked again. `total` is what the owner agrees to lock, so their wallet shows it.
   */
  approve: ({id, request, total}: {id: u64, request: u64, total: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Array<u64>>>>

  /**
   * Construct and simulate a decline transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The owner says no. Nothing was locked, so nothing moves.
   */
  decline: ({id, request}: {id: u64, request: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a reclaim transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Sends the owner the money of a cheque its holder returned, once. Anyone may call it. It never
   * goes back to the agent.
   */
  reclaim: ({cheque}: {cheque: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a request transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The agent asks its owner to approve a list of cheques. Moves no money. Replaces a list that is
   * still waiting. Returns the request's number.
   */
  request: ({id, payments}: {id: u64, payments: Array<Payment>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a available transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The largest cheque the limits leave room for right now, alone or with the owner's yes. 0 once
   * closed or over.
   */
  available: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a last_request transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The last list the agent asked for, answered or not.
   */
  last_request: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Request>>>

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
      new ContractSpec([ "AAAAAQAAAC1PbmUgY2hlcXVlIGNvdW50ZWQgYWdhaW5zdCB0aGUgMjQtaG91ciBsaW1pdC4AAAAAAAAAAAAABVNwZW5kAAAAAAAAAwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAJhdAAAAAAABgAAAAAAAAACdG8AAAAAABM=",
        "AAAAAwAAAAAAAAAAAAAABkFuc3dlcgAAAAAAAwAAAAAAAAAHV2FpdGluZwAAAAAAAAAAAAAAAAhBcHByb3ZlZAAAAAEAAAAAAAAACERlY2xpbmVkAAAAAg==",
        "AAAAAQAAAAAAAAAAAAAABkxpbWl0cwAAAAAACAAAAAAAAAAFYWxvbmUAAAAAAAAGAAAAAAAAAAttYXhfYmFsYW5jZQAAAAALAAAAAAAAABFtYXhfY2hlcXVlc19hX2RheQAAAAAAAAQAAAAAAAAACG1heF9kYXlzAAAABgAAAAAAAAAIbWF4X21lbW8AAAAEAAAAAAAAAA5tYXhfcGVyX2NoZXF1ZQAAAAAACwAAAAAAAAALbWF4X3Blcl9kYXkAAAAACwAAAAAAAAAMcmVxdWVzdF9saWZlAAAABg==",
        "AAAABQAAAAAAAAAAAAAABkNsb3NlZAAAAAAAAQAAAAZjbG9zZWQAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAIcmV0dXJuZWQAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAABk9wZW5lZAAAAAAAAQAAAAZvcGVuZWQAAAAAAAcAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAFb3duZXIAAAAAAAATAAAAAAAAAAAAAAAFYWdlbnQAAAAAAAATAAAAAAAAAAAAAAAKcGVyX2NoZXF1ZQAAAAAACwAAAAAAAAAAAAAAB3Blcl9kYXkAAAAACwAAAAAAAAAAAAAAB2V4cGlyZXMAAAAABgAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAAAQAAAB5PbmUgY2hlcXVlIHRoZSBhZ2VudCBhc2tzIGZvci4AAAAAAAAAAAAHUGF5bWVudAAAAAAEAAAAAAAAAAZhbW91bnQAAAAAAAsAAAAAAAAABG1lbW8AAAAQAAAAUlNlY29uZHMgZnJvbSB0aGUgb3duZXIncyB5ZXMgdG8gdGhlIGR1ZSBkYXRlLCBzbyBhIGxhdGUgeWVzIGRvZXNuJ3QgbWFrZSBpdCBzdGFsZS4AAAAAAAR0ZXJtAAAABgAAAAAAAAACdG8AAAAAABM=",
        "AAAAAQAAAFhUaGUgbGFzdCBsaXN0IGFuIGFnZW50IGFza2VkIGl0cyBvd25lciB0byBhcHByb3ZlLiBJdCBuZXZlciBjaGFuZ2VzIHVuZGVyIHRoZSBzYW1lIGBpZGAuAAAAAAAAAAdSZXF1ZXN0AAAAAAYAAAAAAAAABmFuc3dlcgAAAAAH0AAAAAZBbnN3ZXIAAAAAAAAAAAACYXQAAAAAAAYAAAAwV3JpdHRlbiBvbiB0aGUgb3duZXIncyB5ZXMsIGluIHRoZSBsaXN0J3Mgb3JkZXIuAAAAB2NoZXF1ZXMAAAAD6gAAAAYAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAhwYXltZW50cwAAA+oAAAfQAAAAB1BheW1lbnQAAAAAAAAAAAV0b3RhbAAAAAAAAAs=",
        "AAAABQAAAAAAAAAAAAAACEFwcHJvdmVkAAAAAQAAAAhhcHByb3ZlZAAAAAQAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAHcmVxdWVzdAAAAAAGAAAAAAAAAAAAAAAFY291bnQAAAAAAAAEAAAAAAAAAAAAAAAFdG90YWwAAAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACERlY2xpbmVkAAAAAQAAAAhkZWNsaW5lZAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAHcmVxdWVzdAAAAAAGAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACFRvcHBlZFVwAAAAAQAAAAl0b3BwZWRfdXAAAAAAAAACAAAAAAAAAAJpZAAAAAAABgAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAAAQAAAAAAAAAAAAAACUFsbG93YW5jZQAAAAAAAAgAAAAAAAAABWFnZW50AAAAAAAAEwAAADRVU0RDIHN0aWxsIGhlcmUgZm9yIHRoZSBhZ2VudCB0byB3cml0ZSBjaGVxdWVzIHdpdGguAAAAB2JhbGFuY2UAAAAACwAAAAAAAAAGY2xvc2VkAAAAAAABAAAAMlRoZSBhZ2VudCBjYW4gd3JpdGUgdW50aWwgdGhpcyBtb21lbnQsIGluIHNlY29uZHMuAAAAAAAHZXhwaXJlcwAAAAAGAAAAAAAAAAVvd25lcgAAAAAAABMAAAAAAAAACnBlcl9jaGVxdWUAAAAAAAsAAAAAAAAAB3Blcl9kYXkAAAAACwAAADFUaGUgbGFzdCAyNCBob3VycycgY2hlcXVlcywgYXMgb2YgdGhlIGxhc3Qgd3JpdGUuAAAAAAAABnJlY2VudAAAAAAD6gAAB9AAAAAFU3BlbmQAAAA=",
        "AAAABQAAAAAAAAAAAAAACVJlY2xhaW1lZAAAAAAAAAEAAAAJcmVjbGFpbWVkAAAAAAAAAwAAAAAAAAAGY2hlcXVlAAAAAAAGAAAAAQAAAAAAAAAFb3duZXIAAAAAAAATAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACVJlcXVlc3RlZAAAAAAAAAEAAAAJcmVxdWVzdGVkAAAAAAAABAAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAdyZXF1ZXN0AAAAAAYAAAAAAAAAAAAAAAVjb3VudAAAAAAAAAQAAAAAAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAACkFnZW50V3JvdGUAAAAAAAEAAAALYWdlbnRfd3JvdGUAAAAABAAAAAAAAAACaWQAAAAAAAYAAAABAAAAAAAAAAZjaGVxdWUAAAAAAAYAAAAAAAAAAAAAAAJ0bwAAAAAAEwAAAAAAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABAAAAAAAAAAAAAAADkFsbG93YW5jZUVycm9yAAAAAAAXAAAAAAAAAAhOb3RGb3VuZAAAAAEAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAACAAAAAAAAAAxJbnZhbGlkTGltaXQAAAADAAAAAAAAAA1JbnZhbGlkRXhwaXJ5AAAAAAAABAAAAAAAAAAMSW52YWxpZEFnZW50AAAABQAAAAAAAAAPQmFsYW5jZVRvb0xhcmdlAAAAAAYAAAAAAAAABkNsb3NlZAAAAAAABwAAAAAAAAAHRXhwaXJlZAAAAAAIAAAAAAAAAA9PdmVyQ2hlcXVlTGltaXQAAAAACQAAAAAAAAAMT3ZlckRheUxpbWl0AAAACgAAAAAAAAAOVG9vTWFueUNoZXF1ZXMAAAAAAAsAAAAAAAAADU5vdEVub3VnaExlZnQAAAAAAAAMAAAAAAAAAAtNZW1vVG9vTG9uZwAAAAANAAAAAAAAABBJbnZhbGlkUmVjaXBpZW50AAAADgAAAAAAAAAKRHVlVG9vU29vbgAAAAAADwAAAAAAAAAJRHVlVG9vRmFyAAAAAAAAEAAAAAAAAAALV3JpdGVGYWlsZWQAAAAAEQAAAAAAAAALTm90UmV0dXJuZWQAAAAAEgAAAAAAAAANTmVlZHNBcHByb3ZhbAAAAAAAABMAAAAAAAAACk5vUGF5bWVudHMAAAAAABQAAAAAAAAACU5vUmVxdWVzdAAAAAAAABUAAAAAAAAADlJlcXVlc3RFeHBpcmVkAAAAAAAWAAAAAAAAAA1Ub3RhbE1pc21hdGNoAAAAAAAAFw==",
        "AAAAAAAAAAAAAAADZ2V0AAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+kAAAfQAAAACUFsbG93YW5jZQAAAAAAB9AAAAAOQWxsb3dhbmNlRXJyb3IAAA==",
        "AAAAAAAAAFxQdXRzIGBhbW91bnRgIGluIGFuZCBsZXRzIGBhZ2VudGAgd3JpdGUgY2hlcXVlcyB3aXRoIGl0IHVudGlsIGBleHBpcmVzYC4gUmV0dXJucyB0aGUgbmV3IGlkLgAAAARvcGVuAAAABgAAAAAAAAAFb3duZXIAAAAAAAATAAAAAAAAAAVhZ2VudAAAAAAAABMAAAAAAAAACnBlcl9jaGVxdWUAAAAAAAsAAAAAAAAAB3Blcl9kYXkAAAAACwAAAAAAAAAHZXhwaXJlcwAAAAAGAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAD6QAAAAYAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAIJUaGUgb3duZXIgc3RvcHMgdGhlIGFnZW50IGZvciBnb29kIGFuZCB0YWtlcyBiYWNrIHdoYXQncyBsZWZ0LiBDaGVxdWVzIGFscmVhZHkgd3JpdHRlbiBzdGF5CndyaXR0ZW4uIFdvcmtzIGFmdGVyIHRoZSBlbmQgZGF0ZSB0b28uAAAAAAAFY2xvc2UAAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPpAAAACwAAB9AAAAAOQWxsb3dhbmNlRXJyb3IAAA==",
        "AAAAAAAAAL1UaGUgYWdlbnQgd3JpdGVzIGEgY2hlcXVlIHdpdGggdGhlIGFsbG93YW5jZSdzIG1vbmV5LCB3aXRob3V0IGl0cyBvd25lci4gT25lIGFuIGhvdXIsIGFuZCBvbmUKcGVyc29uIG5ldmVyIGdldHMgbW9yZSB0aGFuIG9uZSBjaGVxdWUncyBsaW1pdCBpbiAyNCBob3VycyB0aGlzIHdheTsgYHJlcXVlc3RgIGlzIGZvciB0aGUgcmVzdC4AAAAAAAAFd3JpdGUAAAAAAAAFAAAAAAAAAAJpZAAAAAAABgAAAAAAAAACdG8AAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAADZHVlAAAAAAYAAAAAAAAABG1lbW8AAAAQAAAAAQAAA+kAAAAGAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAAAAAAAAGY2hlcXVlAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAAAAAAAGbGltaXRzAAAAAAAAAAAAAQAAB9AAAAAGTGltaXRzAAA=",
        "AAAAAAAAAERUaGUgb3duZXIgYWRkcyBtb25leS4gVGhlIGxpbWl0cyBhbmQgdGhlIGVuZCBkYXRlIHN0YXkgYXMgdGhleSB3ZXJlLgAAAAZ0b3BfdXAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAD6QAAAAIAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAALVUaGUgb3duZXIgc2F5cyB5ZXMgdG8gZXhhY3RseSB0aGlzIHJlcXVlc3Q6IGV2ZXJ5IGNoZXF1ZSBpbiBpdCBpcyB3cml0dGVuLCBvciBub25lLiBBbGwgbGltaXRzCmFyZSBjaGVja2VkIGFnYWluLiBgdG90YWxgIGlzIHdoYXQgdGhlIG93bmVyIGFncmVlcyB0byBsb2NrLCBzbyB0aGVpciB3YWxsZXQgc2hvd3MgaXQuAAAAAAAAB2FwcHJvdmUAAAAAAwAAAAAAAAACaWQAAAAAAAYAAAAAAAAAB3JlcXVlc3QAAAAABgAAAAAAAAAFdG90YWwAAAAAAAALAAAAAQAAA+kAAAPqAAAABgAAB9AAAAAOQWxsb3dhbmNlRXJyb3IAAA==",
        "AAAAAAAAADhUaGUgb3duZXIgc2F5cyBuby4gTm90aGluZyB3YXMgbG9ja2VkLCBzbyBub3RoaW5nIG1vdmVzLgAAAAdkZWNsaW5lAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAdyZXF1ZXN0AAAAAAYAAAABAAAD6QAAAAIAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAHVTZW5kcyB0aGUgb3duZXIgdGhlIG1vbmV5IG9mIGEgY2hlcXVlIGl0cyBob2xkZXIgcmV0dXJuZWQsIG9uY2UuIEFueW9uZSBtYXkgY2FsbCBpdC4gSXQgbmV2ZXIKZ29lcyBiYWNrIHRvIHRoZSBhZ2VudC4AAAAAAAAHcmVjbGFpbQAAAAABAAAAAAAAAAZjaGVxdWUAAAAAAAYAAAABAAAD6QAAAAsAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAItUaGUgYWdlbnQgYXNrcyBpdHMgb3duZXIgdG8gYXBwcm92ZSBhIGxpc3Qgb2YgY2hlcXVlcy4gTW92ZXMgbm8gbW9uZXkuIFJlcGxhY2VzIGEgbGlzdCB0aGF0IGlzCnN0aWxsIHdhaXRpbmcuIFJldHVybnMgdGhlIHJlcXVlc3QncyBudW1iZXIuAAAAAAdyZXF1ZXN0AAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAhwYXltZW50cwAAA+oAAAfQAAAAB1BheW1lbnQAAAAAAQAAA+kAAAAGAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAAG1UaGUgbGFyZ2VzdCBjaGVxdWUgdGhlIGxpbWl0cyBsZWF2ZSByb29tIGZvciByaWdodCBub3csIGFsb25lIG9yIHdpdGggdGhlIG93bmVyJ3MgeWVzLiAwIG9uY2UKY2xvc2VkIG9yIG92ZXIuAAAAAAAACWF2YWlsYWJsZQAAAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+kAAAALAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAADNUaGUgbGFzdCBsaXN0IHRoZSBhZ2VudCBhc2tlZCBmb3IsIGFuc3dlcmVkIG9yIG5vdC4AAAAADGxhc3RfcmVxdWVzdAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+gAAAfQAAAAB1JlcXVlc3QA",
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
        approve: this.txFromJSON<Result<Array<u64>>>,
        decline: this.txFromJSON<Result<void>>,
        reclaim: this.txFromJSON<Result<i128>>,
        request: this.txFromJSON<Result<u64>>,
        available: this.txFromJSON<Result<i128>>,
        last_request: this.txFromJSON<Option<Request>>
  }
}