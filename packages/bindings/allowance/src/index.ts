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
 * One cheque or tab counted against the 24-hour limit.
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
  max_tabs: u32;
  request_life: u64;
}


/**
 * A tab's running total and the agent's signature over it.
 */
export interface Signed {
  signature: Buffer;
  total: i128;
}




/**
 * One cheque or tab the agent asks for.
 */
export interface Payment {
  amount: i128;
  memo: string;
  /**
 * Set for a tab: the key that signs its running totals. Not set for a cheque.
 */
tab: Option<Buffer>;
  /**
 * Seconds from the owner's yes to the due date, so a late yes doesn't make it stale.
 * A tab has no due date, so its term isn't used.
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
  id: u64;
  payments: Array<Payment>;
  total: i128;
  /**
 * Written on the owner's yes, in the list's order: each cheque's number, or the tab's.
 */
written: Array<u64>;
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
 * The last 24 hours' cheques and tabs, as of the last write.
 */
recent: Array<Spend>;
  /**
 * Tabs whose rest hasn't come back yet.
 */
tabs: Array<u64>;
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
  23: {message:"TotalMismatch"},
  24: {message:"TooManyTabs"},
  25: {message:"TabFailed"}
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
   * Construct and simulate a tabs transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  tabs: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a close transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The owner stops the agent for good and takes back what's left. Cheques already written stay
   * written. Every open tab starts its waiting period, and its rest then goes to the owner. Works
   * after the end date too.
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
   * The owner says yes to exactly this request: every cheque in it is written and
   * every tab opened, or none. All limits
   * are checked again. `total` is what the owner agrees to lock, so their wallet shows it.
   */
  approve: ({id, request, total}: {id: u64, request: u64, total: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Array<u64>>>>

  /**
   * Construct and simulate a decline transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The owner says no. Nothing was locked, so nothing moves.
   */
  decline: ({id, request}: {id: u64, request: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a end_tab transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Ends a tab and puts the rest back in the allowance, or sends it to the owner if that is
   * closed. The service ends it with its last signed total. After the waiting period, or if the tab
   * is closed already, anyone can. Returns the rest.
   */
  end_tab: ({tab, last}: {tab: u64, last: Option<Signed>}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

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
   * Construct and simulate a open_tab transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The agent locks `amount` for one service, which it then pays bit by bit with totals signed by
   * `key`. It counts as a cheque for the whole amount, and what comes back doesn't undo that.
   */
  open_tab: ({id, key, to, amount, memo}: {id: u64, key: Buffer, to: string, amount: i128, memo: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a available transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The largest cheque the limits leave room for right now, alone or with the owner's yes. 0 once
   * closed or over.
   */
  available: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a leave_tab transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The agent or its owner wants a tab's rest back. The service can still collect until the
   * returned moment; then `end_tab` works for anyone.
   */
  leave_tab: ({who, tab}: {who: string, tab: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<u64>>>

  /**
   * Construct and simulate a last_request transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The last list the agent asked for, answered or not.
   */
  last_request: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Request>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {cheque, tabs}: {cheque: string, tabs: string},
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
    return ContractClient.deploy({cheque, tabs}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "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",
        "AAAAAAAAAAAAAAAEdGFicwAAAAAAAAABAAAAEw==",
        "AAAAAAAAANFUaGUgb3duZXIgc3RvcHMgdGhlIGFnZW50IGZvciBnb29kIGFuZCB0YWtlcyBiYWNrIHdoYXQncyBsZWZ0LiBDaGVxdWVzIGFscmVhZHkgd3JpdHRlbiBzdGF5CndyaXR0ZW4uIEV2ZXJ5IG9wZW4gdGFiIHN0YXJ0cyBpdHMgd2FpdGluZyBwZXJpb2QsIGFuZCBpdHMgcmVzdCB0aGVuIGdvZXMgdG8gdGhlIG93bmVyLiBXb3JrcwphZnRlciB0aGUgZW5kIGRhdGUgdG9vLgAAAAAAAAVjbG9zZQAAAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+kAAAALAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAAL1UaGUgYWdlbnQgd3JpdGVzIGEgY2hlcXVlIHdpdGggdGhlIGFsbG93YW5jZSdzIG1vbmV5LCB3aXRob3V0IGl0cyBvd25lci4gT25lIGFuIGhvdXIsIGFuZCBvbmUKcGVyc29uIG5ldmVyIGdldHMgbW9yZSB0aGFuIG9uZSBjaGVxdWUncyBsaW1pdCBpbiAyNCBob3VycyB0aGlzIHdheTsgYHJlcXVlc3RgIGlzIGZvciB0aGUgcmVzdC4AAAAAAAAFd3JpdGUAAAAAAAAFAAAAAAAAAAJpZAAAAAAABgAAAAAAAAACdG8AAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAADZHVlAAAAAAYAAAAAAAAABG1lbW8AAAAQAAAAAQAAA+kAAAAGAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAAAAAAAAGY2hlcXVlAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAAAAAAAGbGltaXRzAAAAAAAAAAAAAQAAB9AAAAAGTGltaXRzAAA=",
        "AAAAAAAAAERUaGUgb3duZXIgYWRkcyBtb25leS4gVGhlIGxpbWl0cyBhbmQgdGhlIGVuZCBkYXRlIHN0YXkgYXMgdGhleSB3ZXJlLgAAAAZ0b3BfdXAAAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAD6QAAAAIAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAMpUaGUgb3duZXIgc2F5cyB5ZXMgdG8gZXhhY3RseSB0aGlzIHJlcXVlc3Q6IGV2ZXJ5IGNoZXF1ZSBpbiBpdCBpcyB3cml0dGVuIGFuZApldmVyeSB0YWIgb3BlbmVkLCBvciBub25lLiBBbGwgbGltaXRzCmFyZSBjaGVja2VkIGFnYWluLiBgdG90YWxgIGlzIHdoYXQgdGhlIG93bmVyIGFncmVlcyB0byBsb2NrLCBzbyB0aGVpciB3YWxsZXQgc2hvd3MgaXQuAAAAAAAHYXBwcm92ZQAAAAADAAAAAAAAAAJpZAAAAAAABgAAAAAAAAAHcmVxdWVzdAAAAAAGAAAAAAAAAAV0b3RhbAAAAAAAAAsAAAABAAAD6QAAA+oAAAAGAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAADhUaGUgb3duZXIgc2F5cyBuby4gTm90aGluZyB3YXMgbG9ja2VkLCBzbyBub3RoaW5nIG1vdmVzLgAAAAdkZWNsaW5lAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAdyZXF1ZXN0AAAAAAYAAAABAAAD6QAAAAIAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAOhFbmRzIGEgdGFiIGFuZCBwdXRzIHRoZSByZXN0IGJhY2sgaW4gdGhlIGFsbG93YW5jZSwgb3Igc2VuZHMgaXQgdG8gdGhlIG93bmVyIGlmIHRoYXQgaXMKY2xvc2VkLiBUaGUgc2VydmljZSBlbmRzIGl0IHdpdGggaXRzIGxhc3Qgc2lnbmVkIHRvdGFsLiBBZnRlciB0aGUgd2FpdGluZyBwZXJpb2QsIG9yIGlmIHRoZSB0YWIKaXMgY2xvc2VkIGFscmVhZHksIGFueW9uZSBjYW4uIFJldHVybnMgdGhlIHJlc3QuAAAAB2VuZF90YWIAAAAAAgAAAAAAAAADdGFiAAAAAAYAAAAAAAAABGxhc3QAAAPoAAAH0AAAAAZTaWduZWQAAAAAAAEAAAPpAAAACwAAB9AAAAAOQWxsb3dhbmNlRXJyb3IAAA==",
        "AAAAAAAAAHVTZW5kcyB0aGUgb3duZXIgdGhlIG1vbmV5IG9mIGEgY2hlcXVlIGl0cyBob2xkZXIgcmV0dXJuZWQsIG9uY2UuIEFueW9uZSBtYXkgY2FsbCBpdC4gSXQgbmV2ZXIKZ29lcyBiYWNrIHRvIHRoZSBhZ2VudC4AAAAAAAAHcmVjbGFpbQAAAAABAAAAAAAAAAZjaGVxdWUAAAAAAAYAAAABAAAD6QAAAAsAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAItUaGUgYWdlbnQgYXNrcyBpdHMgb3duZXIgdG8gYXBwcm92ZSBhIGxpc3Qgb2YgY2hlcXVlcy4gTW92ZXMgbm8gbW9uZXkuIFJlcGxhY2VzIGEgbGlzdCB0aGF0IGlzCnN0aWxsIHdhaXRpbmcuIFJldHVybnMgdGhlIHJlcXVlc3QncyBudW1iZXIuAAAAAAdyZXF1ZXN0AAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAhwYXltZW50cwAAA+oAAAfQAAAAB1BheW1lbnQAAAAAAQAAA+kAAAAGAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAALdUaGUgYWdlbnQgbG9ja3MgYGFtb3VudGAgZm9yIG9uZSBzZXJ2aWNlLCB3aGljaCBpdCB0aGVuIHBheXMgYml0IGJ5IGJpdCB3aXRoIHRvdGFscyBzaWduZWQgYnkKYGtleWAuIEl0IGNvdW50cyBhcyBhIGNoZXF1ZSBmb3IgdGhlIHdob2xlIGFtb3VudCwgYW5kIHdoYXQgY29tZXMgYmFjayBkb2Vzbid0IHVuZG8gdGhhdC4AAAAACG9wZW5fdGFiAAAABQAAAAAAAAACaWQAAAAAAAYAAAAAAAAAA2tleQAAAAPuAAAAIAAAAAAAAAACdG8AAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAEbWVtbwAAABAAAAABAAAD6QAAAAYAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAAG1UaGUgbGFyZ2VzdCBjaGVxdWUgdGhlIGxpbWl0cyBsZWF2ZSByb29tIGZvciByaWdodCBub3csIGFsb25lIG9yIHdpdGggdGhlIG93bmVyJ3MgeWVzLiAwIG9uY2UKY2xvc2VkIG9yIG92ZXIuAAAAAAAACWF2YWlsYWJsZQAAAAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+kAAAALAAAH0AAAAA5BbGxvd2FuY2VFcnJvcgAA",
        "AAAAAAAAAIlUaGUgYWdlbnQgb3IgaXRzIG93bmVyIHdhbnRzIGEgdGFiJ3MgcmVzdCBiYWNrLiBUaGUgc2VydmljZSBjYW4gc3RpbGwgY29sbGVjdCB1bnRpbCB0aGUKcmV0dXJuZWQgbW9tZW50OyB0aGVuIGBlbmRfdGFiYCB3b3JrcyBmb3IgYW55b25lLgAAAAAAAAlsZWF2ZV90YWIAAAAAAAACAAAAAAAAAAN3aG8AAAAAEwAAAAAAAAADdGFiAAAAAAYAAAABAAAD6QAAAAYAAAfQAAAADkFsbG93YW5jZUVycm9yAAA=",
        "AAAAAAAAADNUaGUgbGFzdCBsaXN0IHRoZSBhZ2VudCBhc2tlZCBmb3IsIGFuc3dlcmVkIG9yIG5vdC4AAAAADGxhc3RfcmVxdWVzdAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+gAAAfQAAAAB1JlcXVlc3QA",
        "AAAAAAAAADRgY2hlcXVlYCwgYHRhYnNgIGFuZCB0aGVpciBhc3NldCBhcmUgZml4ZWQgZm9yIGxpZmUuAAAADV9fY29uc3RydWN0b3IAAAAAAAACAAAAAAAAAAZjaGVxdWUAAAAAABMAAAAAAAAABHRhYnMAAAATAAAAAA==" ]),
      options
    )
  }
  public readonly fromJSON = {
    get: this.txFromJSON<Result<Allowance>>,
        open: this.txFromJSON<Result<u64>>,
        tabs: this.txFromJSON<string>,
        close: this.txFromJSON<Result<i128>>,
        write: this.txFromJSON<Result<u64>>,
        cheque: this.txFromJSON<string>,
        limits: this.txFromJSON<Limits>,
        top_up: this.txFromJSON<Result<void>>,
        approve: this.txFromJSON<Result<Array<u64>>>,
        decline: this.txFromJSON<Result<void>>,
        end_tab: this.txFromJSON<Result<i128>>,
        reclaim: this.txFromJSON<Result<i128>>,
        request: this.txFromJSON<Result<u64>>,
        open_tab: this.txFromJSON<Result<u64>>,
        available: this.txFromJSON<Result<i128>>,
        leave_tab: this.txFromJSON<Result<u64>>,
        last_request: this.txFromJSON<Option<Request>>
  }
}