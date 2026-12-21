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
 * A cheque the pool paid for: its cost, when it was bought, and its straight-line accrual rate.
 */
export interface Held {
  cost: i128;
  due: u64;
  face: i128;
  rate: i128;
  start: u64;
}


export interface Quote {
  due: u64;
  face: i128;
  fee: i128;
  price: i128;
}





export interface PoolInit {
  asset: string;
  cheque: string;
  day_seconds: u64;
  fee_bps: u32;
  guardian: string;
  max_cheque: i128;
  max_venue_bps: u32;
  min_lead_days: u32;
  rate_bps: u32;
  treasury: string;
  venue: string;
}



export const PoolError = {
  1: {message:"InvalidAmount"},
  2: {message:"ChequeNotOpen"},
  3: {message:"TooCloseToDue"},
  4: {message:"ChequeTooLarge"},
  5: {message:"BelowMinOut"},
  6: {message:"InsufficientLiquidity"},
  7: {message:"NotGuardian"},
  8: {message:"VenueNotActive"},
  9: {message:"VenueCapExceeded"},
  10: {message:"VenueHealthy"},
  11: {message:"InsufficientShares"},
  12: {message:"Paused"},
  13: {message:"WrongAsset"},
  14: {message:"NotAdmin"},
  15: {message:"ParamOutOfRange"},
  16: {message:"NotHolder"}
}


/**
 * Everything a dashboard needs to show the pool's value, read in one call.
 */
export interface PoolState {
  accrued: i128;
  cash: i128;
  cost: i128;
  held: u32;
  paused: boolean;
  total_shares: i128;
  value: i128;
  venue_value: i128;
}



/**
 * The new value of an admin parameter.
 */
export type ParamValue = {tag: "Bps", values: readonly [u32]} | {tag: "Paused", values: readonly [boolean]} | {tag: "Guardian", values: readonly [string]};

export interface Client {
  /**
   * Construct and simulate a held transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  held: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Option<Held>>>

  /**
   * Construct and simulate a park transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Guardian only: supplies spare cash to the venue while it is active, up to `max_venue_bps`.
   */
  park: ({caller, amount}: {caller: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a admin transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  admin: (options?: MethodOptions) => Promise<AssembledTransaction<string>>

  /**
   * Construct and simulate a quote transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  quote: ({id}: {id: u64}, options?: MethodOptions) => Promise<AssembledTransaction<Result<Quote>>>

  /**
   * Construct and simulate a state transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  state: (options?: MethodOptions) => Promise<AssembledTransaction<PoolState>>

  /**
   * Construct and simulate a config transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  config: (options?: MethodOptions) => Promise<AssembledTransaction<PoolInit>>

  /**
   * Construct and simulate a shares transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  shares: ({saver}: {saver: string}, options?: MethodOptions) => Promise<AssembledTransaction<i128>>

  /**
   * Construct and simulate a unpark transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * The guardian any time; anyone once the venue is not active. Pulls up to `amount` back to cash.
   */
  unpark: ({caller, amount}: {caller: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a deposit transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Mints shares at the current share price (the first deposit mints 1:1). Refused while paused.
   */
  deposit: ({saver, amount}: {saver: string, amount: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a set_fee transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_fee: ({fee_bps}: {fee_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a cash_now transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Buys the holder's cheque now: pays `price` to the holder and `fee` to the treasury.
   */
  cash_now: ({holder, id, min_out}: {holder: string, id: u64, min_out: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a set_rate transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_rate: ({rate_bps}: {rate_bps: u32}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a withdraw transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Burns shares for their value. Works while paused; pulls from the venue if cash is short.
   */
  withdraw: ({saver, shares}: {saver: string, shares: i128}, options?: MethodOptions) => Promise<AssembledTransaction<Result<i128>>>

  /**
   * Construct and simulate a set_paused transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Pausing stops deposits and cash-outs. Withdrawals, settling and unparking stay open.
   */
  set_paused: ({paused}: {paused: boolean}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

  /**
   * Construct and simulate a settle_due transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   * Anyone: settles up to `max` (at most 20) overdue cheques the pool holds, oldest due first.
   */
  settle_due: ({max}: {max: u32}, options?: MethodOptions) => Promise<AssembledTransaction<u32>>

  /**
   * Construct and simulate a set_guardian transaction. Returns an `AssembledTransaction` object which will have a `result` field containing the result of the simulation. If this transaction changes contract state, you will need to call `signAndSend()` on the returned object.
   */
  set_guardian: ({guardian}: {guardian: string}, options?: MethodOptions) => Promise<AssembledTransaction<Result<void>>>

}
export class Client extends ContractClient {
  static async deploy<T = Client>(
        /** Constructor/Initialization Args for the contract's `__constructor` method */
        {admin, init}: {admin: string, init: PoolInit},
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
    return ContractClient.deploy({admin, init}, options)
  }
  constructor(public readonly options: ContractClientOptions) {
    super(
      new ContractSpec([ "AAAAAQAAAF1BIGNoZXF1ZSB0aGUgcG9vbCBwYWlkIGZvcjogaXRzIGNvc3QsIHdoZW4gaXQgd2FzIGJvdWdodCwgYW5kIGl0cyBzdHJhaWdodC1saW5lIGFjY3J1YWwgcmF0ZS4AAAAAAAAAAAAABEhlbGQAAAAFAAAAAAAAAARjb3N0AAAACwAAAAAAAAADZHVlAAAAAAYAAAAAAAAABGZhY2UAAAALAAAAAAAAAARyYXRlAAAACwAAAAAAAAAFc3RhcnQAAAAAAAAG",
        "AAAAAQAAAAAAAAAAAAAABVF1b3RlAAAAAAAABAAAAAAAAAADZHVlAAAAAAYAAAAAAAAABGZhY2UAAAALAAAAAAAAAANmZWUAAAAACwAAAAAAAAAFcHJpY2UAAAAAAAAL",
        "AAAABQAAAAAAAAAAAAAABkNhc2hlZAAAAAAAAQAAAAZjYXNoZWQAAAAAAAQAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAGaG9sZGVyAAAAAAATAAAAAAAAAAAAAAAFcHJpY2UAAAAAAAALAAAAAAAAAAAAAAADZmVlAAAAAAsAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAABlBhcmtlZAAAAAAAAQAAAAZwYXJrZWQAAAAAAAEAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAC",
        "AAAABQAAAAAAAAAAAAAAB1NldHRsZWQAAAAAAQAAAAdzZXR0bGVkAAAAAAIAAAAAAAAAAmlkAAAAAAAGAAAAAQAAAAAAAAAEZmFjZQAAAAsAAAAAAAAAAg==",
        "AAAAAQAAAAAAAAAAAAAACFBvb2xJbml0AAAACwAAAAAAAAAFYXNzZXQAAAAAAAATAAAAAAAAAAZjaGVxdWUAAAAAABMAAAAAAAAAC2RheV9zZWNvbmRzAAAAAAYAAAAAAAAAB2ZlZV9icHMAAAAABAAAAAAAAAAIZ3VhcmRpYW4AAAATAAAAAAAAAAptYXhfY2hlcXVlAAAAAAALAAAAAAAAAA1tYXhfdmVudWVfYnBzAAAAAAAABAAAAAAAAAANbWluX2xlYWRfZGF5cwAAAAAAAAQAAAAAAAAACHJhdGVfYnBzAAAABAAAAAAAAAAIdHJlYXN1cnkAAAATAAAAAAAAAAV2ZW51ZQAAAAAAABM=",
        "AAAABQAAAAAAAAAAAAAACFBhcmFtU2V0AAAAAQAAAAlwYXJhbV9zZXQAAAAAAAACAAAAAAAAAARuYW1lAAAAEQAAAAEAAAAAAAAABXZhbHVlAAAAAAAH0AAAAApQYXJhbVZhbHVlAAAAAAAAAAAAAg==",
        "AAAABQAAAAAAAAAAAAAACFVucGFya2VkAAAAAQAAAAh1bnBhcmtlZAAAAAIAAAAAAAAABmFtb3VudAAAAAAACwAAAAAAAAAAAAAAC2J5X2d1YXJkaWFuAAAAAAEAAAAAAAAAAg==",
        "AAAABAAAAAAAAAAAAAAACVBvb2xFcnJvcgAAAAAAABAAAAAAAAAADUludmFsaWRBbW91bnQAAAAAAAABAAAAAAAAAA1DaGVxdWVOb3RPcGVuAAAAAAAAAgAAAAAAAAANVG9vQ2xvc2VUb0R1ZQAAAAAAAAMAAAAAAAAADkNoZXF1ZVRvb0xhcmdlAAAAAAAEAAAAAAAAAAtCZWxvd01pbk91dAAAAAAFAAAAAAAAABVJbnN1ZmZpY2llbnRMaXF1aWRpdHkAAAAAAAAGAAAAAAAAAAtOb3RHdWFyZGlhbgAAAAAHAAAAAAAAAA5WZW51ZU5vdEFjdGl2ZQAAAAAACAAAAAAAAAAQVmVudWVDYXBFeGNlZWRlZAAAAAkAAAAAAAAADFZlbnVlSGVhbHRoeQAAAAoAAAAAAAAAEkluc3VmZmljaWVudFNoYXJlcwAAAAAACwAAAAAAAAAGUGF1c2VkAAAAAAAMAAAAAAAAAApXcm9uZ0Fzc2V0AAAAAAANAAAAAAAAAAhOb3RBZG1pbgAAAA4AAAAAAAAAD1BhcmFtT3V0T2ZSYW5nZQAAAAAPAAAAAAAAAAlOb3RIb2xkZXIAAAAAAAAQ",
        "AAAAAQAAAEhFdmVyeXRoaW5nIGEgZGFzaGJvYXJkIG5lZWRzIHRvIHNob3cgdGhlIHBvb2wncyB2YWx1ZSwgcmVhZCBpbiBvbmUgY2FsbC4AAAAAAAAACVBvb2xTdGF0ZQAAAAAAAAgAAAAAAAAAB2FjY3J1ZWQAAAAACwAAAAAAAAAEY2FzaAAAAAsAAAAAAAAABGNvc3QAAAALAAAAAAAAAARoZWxkAAAABAAAAAAAAAAGcGF1c2VkAAAAAAABAAAAAAAAAAx0b3RhbF9zaGFyZXMAAAALAAAAAAAAAAV2YWx1ZQAAAAAAAAsAAAAAAAAAC3ZlbnVlX3ZhbHVlAAAAAAs=",
        "AAAABQAAAAAAAAAAAAAACURlcG9zaXRlZAAAAAAAAAEAAAAJZGVwb3NpdGVkAAAAAAAAAwAAAAAAAAAFc2F2ZXIAAAAAAAATAAAAAQAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAAAAAAGc2hhcmVzAAAAAAALAAAAAAAAAAI=",
        "AAAABQAAAAAAAAAAAAAACVdpdGhkcmF3bgAAAAAAAAEAAAAJd2l0aGRyYXduAAAAAAAAAwAAAAAAAAAFc2F2ZXIAAAAAAAATAAAAAQAAAAAAAAAGc2hhcmVzAAAAAAALAAAAAAAAAAAAAAAGYW1vdW50AAAAAAALAAAAAAAAAAI=",
        "AAAAAgAAACRUaGUgbmV3IHZhbHVlIG9mIGFuIGFkbWluIHBhcmFtZXRlci4AAAAAAAAAClBhcmFtVmFsdWUAAAAAAAMAAAABAAAAAAAAAANCcHMAAAAAAQAAAAQAAAABAAAAAAAAAAZQYXVzZWQAAAAAAAEAAAABAAAAAQAAAAAAAAAIR3VhcmRpYW4AAAABAAAAEw==",
        "AAAAAAAAAAAAAAAEaGVsZAAAAAEAAAAAAAAAAmlkAAAAAAAGAAAAAQAAA+gAAAfQAAAABEhlbGQ=",
        "AAAAAAAAAFpHdWFyZGlhbiBvbmx5OiBzdXBwbGllcyBzcGFyZSBjYXNoIHRvIHRoZSB2ZW51ZSB3aGlsZSBpdCBpcyBhY3RpdmUsIHVwIHRvIGBtYXhfdmVudWVfYnBzYC4AAAAAAARwYXJrAAAAAgAAAAAAAAAGY2FsbGVyAAAAAAATAAAAAAAAAAZhbW91bnQAAAAAAAsAAAABAAAD6QAAAAIAAAfQAAAACVBvb2xFcnJvcgAAAA==",
        "AAAAAAAAAAAAAAAFYWRtaW4AAAAAAAAAAAAAAQAAABM=",
        "AAAAAAAAAAAAAAAFcXVvdGUAAAAAAAABAAAAAAAAAAJpZAAAAAAABgAAAAEAAAPpAAAH0AAAAAVRdW90ZQAAAAAAB9AAAAAJUG9vbEVycm9yAAAA",
        "AAAAAAAAAAAAAAAFc3RhdGUAAAAAAAAAAAAAAQAAB9AAAAAJUG9vbFN0YXRlAAAA",
        "AAAAAAAAAAAAAAAGY29uZmlnAAAAAAAAAAAAAQAAB9AAAAAIUG9vbEluaXQ=",
        "AAAAAAAAAAAAAAAGc2hhcmVzAAAAAAABAAAAAAAAAAVzYXZlcgAAAAAAABMAAAABAAAACw==",
        "AAAAAAAAAF5UaGUgZ3VhcmRpYW4gYW55IHRpbWU7IGFueW9uZSBvbmNlIHRoZSB2ZW51ZSBpcyBub3QgYWN0aXZlLiBQdWxscyB1cCB0byBgYW1vdW50YCBiYWNrIHRvIGNhc2guAAAAAAAGdW5wYXJrAAAAAAACAAAAAAAAAAZjYWxsZXIAAAAAABMAAAAAAAAABmFtb3VudAAAAAAACwAAAAEAAAPpAAAACwAAB9AAAAAJUG9vbEVycm9yAAAA",
        "AAAAAAAAAFxNaW50cyBzaGFyZXMgYXQgdGhlIGN1cnJlbnQgc2hhcmUgcHJpY2UgKHRoZSBmaXJzdCBkZXBvc2l0IG1pbnRzIDE6MSkuIFJlZnVzZWQgd2hpbGUgcGF1c2VkLgAAAAdkZXBvc2l0AAAAAAIAAAAAAAAABXNhdmVyAAAAAAAAEwAAAAAAAAAGYW1vdW50AAAAAAALAAAAAQAAA+kAAAALAAAH0AAAAAlQb29sRXJyb3IAAAA=",
        "AAAAAAAAAAAAAAAHc2V0X2ZlZQAAAAABAAAAAAAAAAdmZWVfYnBzAAAAAAQAAAABAAAD6QAAAAIAAAfQAAAACVBvb2xFcnJvcgAAAA==",
        "AAAAAAAAAFNCdXlzIHRoZSBob2xkZXIncyBjaGVxdWUgbm93OiBwYXlzIGBwcmljZWAgdG8gdGhlIGhvbGRlciBhbmQgYGZlZWAgdG8gdGhlIHRyZWFzdXJ5LgAAAAAIY2FzaF9ub3cAAAADAAAAAAAAAAZob2xkZXIAAAAAABMAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAdtaW5fb3V0AAAAAAsAAAABAAAD6QAAAAsAAAfQAAAACVBvb2xFcnJvcgAAAA==",
        "AAAAAAAAAAAAAAAIc2V0X3JhdGUAAAABAAAAAAAAAAhyYXRlX2JwcwAAAAQAAAABAAAD6QAAAAIAAAfQAAAACVBvb2xFcnJvcgAAAA==",
        "AAAAAAAAAFhCdXJucyBzaGFyZXMgZm9yIHRoZWlyIHZhbHVlLiBXb3JrcyB3aGlsZSBwYXVzZWQ7IHB1bGxzIGZyb20gdGhlIHZlbnVlIGlmIGNhc2ggaXMgc2hvcnQuAAAACHdpdGhkcmF3AAAAAgAAAAAAAAAFc2F2ZXIAAAAAAAATAAAAAAAAAAZzaGFyZXMAAAAAAAsAAAABAAAD6QAAAAsAAAfQAAAACVBvb2xFcnJvcgAAAA==",
        "AAAAAAAAAFRQYXVzaW5nIHN0b3BzIGRlcG9zaXRzIGFuZCBjYXNoLW91dHMuIFdpdGhkcmF3YWxzLCBzZXR0bGluZyBhbmQgdW5wYXJraW5nIHN0YXkgb3Blbi4AAAAKc2V0X3BhdXNlZAAAAAAAAQAAAAAAAAAGcGF1c2VkAAAAAAABAAAAAQAAA+kAAAACAAAH0AAAAAlQb29sRXJyb3IAAAA=",
        "AAAAAAAAAFpBbnlvbmU6IHNldHRsZXMgdXAgdG8gYG1heGAgKGF0IG1vc3QgMjApIG92ZXJkdWUgY2hlcXVlcyB0aGUgcG9vbCBob2xkcywgb2xkZXN0IGR1ZSBmaXJzdC4AAAAAAApzZXR0bGVfZHVlAAAAAAABAAAAAAAAAANtYXgAAAAABAAAAAEAAAAE",
        "AAAAAAAAAAAAAAAMc2V0X2d1YXJkaWFuAAAAAQAAAAAAAAAIZ3VhcmRpYW4AAAATAAAAAQAAA+kAAAACAAAH0AAAAAlQb29sRXJyb3IAAAA=",
        "AAAAAAAAAK5gYXNzZXRgLCBgY2hlcXVlYCBhbmQgYHZlbnVlYCBhcmUgZml4ZWQgZm9yIGxpZmUuIFBhbmljcyB3aXRoIGBQYXJhbU91dE9mUmFuZ2VgIG9yCmBXcm9uZ0Fzc2V0YCBpZiB0aGUgcGFyYW1ldGVycyBhcmUgb3V0IG9mIGJvdW5kcyBvciB0aGUgY2hlcXVlIGNvbnRyYWN0IHVzZXMgYW5vdGhlciBhc3NldC4AAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAAAgAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAARpbml0AAAH0AAAAAhQb29sSW5pdAAAAAA=" ]),
      options
    )
  }
  public readonly fromJSON = {
    held: this.txFromJSON<Option<Held>>,
        park: this.txFromJSON<Result<void>>,
        admin: this.txFromJSON<string>,
        quote: this.txFromJSON<Result<Quote>>,
        state: this.txFromJSON<PoolState>,
        config: this.txFromJSON<PoolInit>,
        shares: this.txFromJSON<i128>,
        unpark: this.txFromJSON<Result<i128>>,
        deposit: this.txFromJSON<Result<i128>>,
        set_fee: this.txFromJSON<Result<void>>,
        cash_now: this.txFromJSON<Result<i128>>,
        set_rate: this.txFromJSON<Result<void>>,
        withdraw: this.txFromJSON<Result<i128>>,
        set_paused: this.txFromJSON<Result<void>>,
        settle_due: this.txFromJSON<u32>,
        set_guardian: this.txFromJSON<Result<void>>
  }
}