// The Postdated client: reads and writes against the deployed contracts.
// Signing happens here with keypairs the caller holds; nothing is sent anywhere else.
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  contract as sc,
  nativeToScVal,
  rpc,
  scValToNative,
  type Transaction,
  xdr,
} from "@stellar/stellar-sdk";
import { Client as ChequeClient, Status, type Cheque } from "../../bindings/cheque/src/index.ts";
import { Client as PoolClient, type PoolState } from "../../bindings/pool/src/index.ts";
import { Client as BatchClient } from "../../bindings/batch/src/index.ts";
import { Client as AllowanceClient, Answer, type Allowance, type Limits as AllowanceLimits, type Payment as AskedPayment, type Request as ApprovalRequest } from "../../bindings/allowance/src/index.ts";
import { Client as TabClient } from "../../bindings/tab/src/index.ts";
import { Client as TapClient } from "../../bindings/tap/src/index.ts";
import { Client as VenueClient } from "../../bindings/venue/src/index.ts";
import { POOL_EVENTS, poolActivity, type PoolActivity } from "./activity.ts";
import type { AgentEvent } from "./agent.ts";
import { PostdatedError, errorFromName, toPostdatedError, type ContractName } from "./errors.ts";
import type { Network } from "./network.ts";
import type { Signer } from "./signer.ts";
import { tabKey, toSigned, type Tab, type TabPayment } from "./tab.ts";

export { Answer, Status, type Allowance, type ApprovalRequest, type AskedPayment, type Cheque, type PoolState };

/** Timeouts from the spec: RPC 10 s; a transaction is watched for up to 30 s. */
export const RPC_TIMEOUT_MS = 10_000;
export const TX_TIMEOUT_S = 30;
/** The batch contract's limits, compiled into it. */
export const BATCH_LIMITS = { payments: 20, payment: 100_000_000_000n, total: 500_000_000_000n, memoBytes: 256 } as const;
/** The allowance contract's limits, compiled into it. */
export const ALLOWANCE_LIMITS = { perCheque: 100_000_000_000n, perDay: 500_000_000_000n, balance: 500_000_000_000n, days: 90, aloneS: 3_600, requestLifeS: 7 * 86_400, tabs: 5 } as const;
/** Whether the owner can still answer this request. `now` is the chain's time. */
export const isWaiting = (r: ApprovalRequest | undefined, now: number): r is ApprovalRequest & { answer: Answer.Waiting } => r?.answer === Answer.Waiting && Number(r.at) + ALLOWANCE_LIMITS.requestLifeS > now;
const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
/** One ledger of slack, so "due in N days" counts from when the cheque lands. */
const LEDGER_SLACK_S = 5;

export interface Sent<T> {
  value: T;
  hash: string;
}

/** One thing that happened to an allowance. `at` is in Unix seconds. An approved list's cheques and tabs share its transaction. */
export type AllowanceEvent = { allowance: bigint; tx: string; at: number; amount: bigint } & (
  | { kind: "opened"; perCheque: bigint; perDay: bigint }
  | { kind: "toppedUp" }
  | { kind: "wrote"; cheque: bigint; to: string }
  | { kind: "tabOpened"; tab: bigint; to: string }
  /** `amount` is what came back. */
  | { kind: "tabEnded"; tab: bigint; paid: bigint }
  | { kind: "requested" | "approved"; request: bigint; count: number }
  | { kind: "declined"; request: bigint }
  | { kind: "closed" }
);

/** One transaction of a tab. Payments signed but not collected yet aren't on chain, so they aren't here. */
export type TabEvent = { tab: bigint; tx: string; at: number } & (
  | { kind: "opened" | "collected"; amount: bigint }
  | { kind: "leaving"; leaves: number }
  /** `amount` is what came back. */
  | { kind: "closed"; amount: bigint }
);

type Unwrapped<T> = T extends sc.Result<infer V> ? V : T;

export function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PostdatedError(`${what} timed out after ${ms / 1000} s`, "network")), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MAX_TRIES = 3;
/** The most the RPC returns in one getLedgerEntries call. */
const MAX_LEDGER_KEYS = 200;
/** How far back findAllowances looks. */
const MAX_ALLOWANCES = 1_000;
class FailedOnChain extends PostdatedError {}

/** Cheques other people may write while a payer reads and approves theirs. */
const SPARE_NUMBERS = 12;
/** Well under what the network allows one transaction to write. */
const MAX_WRITE_KEYS = 90;
/** What one more key costs at most, in stroops. The network gives back what isn't used of the refundable part. */
const KEY_FEE = 25_000n;

/**
 * A transaction may only touch the entries it names, and a cheque's entry is named by its number. The number is known
 * for sure only when the transaction lands, so name the next few as well: a cheque written meanwhile then moves this
 * one along instead of failing it.
 */
function makeRoom<T>(tx: sc.AssembledTransaction<T>, ids: bigint[]): void {
  if (!tx.built || !ids.length) return;
  const old = tx.simulationData.transactionData;
  const data = new SorobanDataBuilder(old);
  const keys = data.getReadWrite();
  const more: xdr.LedgerKey[] = [];
  // [Name, last number]: what this call stores under the last one it writes. Cheques and tabs are numbered apart.
  const last = new Map<string, { n: bigint; k: xdr.LedgerKeyContractData; name: xdr.ScVal }>();
  for (const k of keys) {
    if (k.switch() !== xdr.LedgerEntryType.contractData()) continue;
    const key = k.contractData().key();
    if (key.switch() !== xdr.ScValType.scvVec()) continue;
    const [name, n] = scValToNative(key) as [string, unknown];
    if (typeof n === "bigint" && ids.includes(n) && n > (last.get(name)?.n ?? 0n)) last.set(name, { n, k: k.contractData(), name: key.vec()![0]! });
  }
  for (const { n, k, name } of last.values())
    for (let i = 1n; i <= BigInt(SPARE_NUMBERS) && keys.length + more.length < MAX_WRITE_KEYS; i++)
      more.push(xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: k.contract(), durability: k.durability(), key: xdr.ScVal.scvVec([name, nativeToScVal(n + i, { type: "u64" })]) })));
  if (!more.length) return;
  const fee = BigInt(more.length) * KEY_FEE;
  const used = old.resources();
  const next = data
    .setReadWrite([...keys, ...more])
    // The rest of the call can also need a little more than the simulation measured: its numbers are for that moment.
    .setResources(used.instructions() * 2 + 1_000_000, used.diskReadBytes() * 2, used.writeBytes() * 2 + 1_000)
    .setResourceFee(BigInt(old.resourceFee().toString()) + fee)
    .build();
  // The library builds what it signs from this.
  (tx as unknown as { simulationTransactionData: xdr.SorobanTransactionData }).simulationTransactionData = next;
}

export class Postdated {
  readonly server: rpc.Server;

  constructor(readonly net: Network) {
    this.server = new rpc.Server(net.rpcUrl, { allowHttp: net.rpcUrl.startsWith("http://") });
  }

  // ---- contract clients -------------------------------------------------

  /** `as` simulates on behalf of an address without its key: for refusals only, never for sending. */
  private options(contractId: string, signer?: Signer, as?: string) {
    return {
      contractId,
      networkPassphrase: this.net.passphrase,
      rpcUrl: this.net.rpcUrl,
      allowHttp: this.net.rpcUrl.startsWith("http://"),
      publicKey: signer?.publicKey() ?? as,
      ...(!signer ? {} : "signTransaction" in signer ? { signTransaction: signer.signTransaction } : sc.basicNodeSigner(signer, this.net.passphrase)),
    };
  }
  cheque = (signer?: Signer) => new ChequeClient(this.options(this.net.contracts.cheque, signer));
  pool = (signer?: Signer) => new PoolClient(this.options(this.net.contracts.pool, signer));
  tap = (signer?: Signer) => new TapClient(this.options(this.net.contracts.tap, signer));
  batch = (signer?: Signer) => new BatchClient(this.options(this.net.contracts.batch, signer));
  allowance = (signer?: Signer) => new AllowanceClient(this.options(this.net.contracts.allowance, signer));
  tab = (signer?: Signer) => new TabClient(this.options(this.net.contracts.tab, signer));
  venue = (signer?: Keypair) => new VenueClient(this.options(this.net.contracts.venue, signer));

  /**
   * Simulate, refuse early on a contract error, sign, send and wait for the result.
   * Two cheques written in the same few seconds are simulated with the same number, so the later one fails on
   * chain. A failed transaction changed nothing, so it is simulated and sent again. One that wasn't confirmed
   * in time might still land, so it never is. A wallet isn't asked to sign twice without its owner knowing, so
   * `writes` gives the cheque numbers a call expects, and it is signed with room for later ones too.
   */
  private async invoke<T>(contract: ContractName, signer: Signer, build: () => Promise<sc.AssembledTransaction<T>>, writes?: (value: Unwrapped<T>) => bigint[]): Promise<Sent<Unwrapped<T>>> {
    const tries = "signTransaction" in signer ? 1 : MAX_TRIES;
    for (let n = 1; ; n++) {
      try {
        return await this.send(contract, build, writes);
      } catch (e) {
        if (!(e instanceof FailedOnChain) || n >= tries) throw e;
      }
    }
  }

  private async send<T>(contract: ContractName, build: () => Promise<sc.AssembledTransaction<T>>, writes?: (value: Unwrapped<T>) => bigint[]): Promise<Sent<Unwrapped<T>>> {
    let tx: sc.AssembledTransaction<T>;
    try {
      tx = await withTimeout(build(), RPC_TIMEOUT_MS, `${contract} simulation`);
    } catch (e) {
      throw toPostdatedError(contract, e);
    }
    const sim = tx.simulation;
    if (sim && rpc.Api.isSimulationError(sim)) throw toPostdatedError(contract, sim.error);
    if (writes) makeRoom(tx, writes(this.unwrap(contract, tx.result)));
    let sent: sc.SentTransaction<T>;
    try {
      sent = await tx.signAndSend();
    } catch (e) {
      throw toPostdatedError(contract, e);
    }
    const hash = sent.sendTransactionResponse?.hash ?? "";
    const status = sent.getTransactionResponse?.status;
    if (status === rpc.Api.GetTransactionStatus.FAILED) throw new FailedOnChain(`Transaction ${hash.slice(0, 8)} failed on chain. Nothing moved; try again.`, "network", contract);
    if (status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new PostdatedError(`Transaction ${hash.slice(0, 8)} was not confirmed in time`, "network", contract);
    }
    return { value: this.unwrap(contract, sent.result), hash };
  }

  /** Simulation only: the error the contract would return, or undefined if it would succeed. */
  private async refusal<T>(contract: ContractName, build: () => Promise<sc.AssembledTransaction<T>>): Promise<PostdatedError | undefined> {
    try {
      const tx = await withTimeout(build(), RPC_TIMEOUT_MS, `${contract} simulation`);
      const sim = tx.simulation;
      if (sim && rpc.Api.isSimulationError(sim)) return toPostdatedError(contract, sim.error);
      const r = tx.result as unknown as { isErr?: () => boolean; unwrapErr?: () => { message: string } };
      if (r && typeof r.isErr === "function" && r.isErr()) return errorFromName(contract, r.unwrapErr!().message);
      return undefined;
    } catch (e) {
      const err = toPostdatedError(contract, e);
      if (err.kind === "contract") return err;
      throw err;
    }
  }

  private unwrap<T>(contract: ContractName, result: T): Unwrapped<T> {
    const r = result as unknown as { isErr?: () => boolean; unwrapErr: () => { message: string }; unwrap: () => unknown };
    if (r && typeof r.isErr === "function") {
      if (r.isErr()) throw errorFromName(contract, r.unwrapErr().message);
      return r.unwrap() as Unwrapped<T>;
    }
    return result as Unwrapped<T>;
  }

  private async read<T>(contract: ContractName, build: () => Promise<sc.AssembledTransaction<T>>): Promise<Unwrapped<T>> {
    let tx: sc.AssembledTransaction<T>;
    try {
      tx = await withTimeout(build(), RPC_TIMEOUT_MS, `${contract} read`);
    } catch (e) {
      throw toPostdatedError(contract, e);
    }
    const sim = tx.simulation;
    if (sim && rpc.Api.isSimulationError(sim)) throw toPostdatedError(contract, sim.error);
    return this.unwrap(contract, tx.result);
  }

  // ---- chain reads ------------------------------------------------------

  /** The latest ledger's close time, in unix seconds. Cheque due dates are measured against it. */
  async chainTime(): Promise<number> {
    // One retry: a single slow read from the public RPC shouldn't fail a whole step.
    for (let attempt = 1; ; attempt++) {
      try {
        const l = await withTimeout(this.server.getLatestLedger(), RPC_TIMEOUT_MS, "ledger read");
        const t = Number(l.closeTime);
        if (!Number.isFinite(t) || t <= 0) throw new Error("RPC did not return a close time");
        return t;
      } catch (e) {
        if (attempt >= 2) throw toPostdatedError(undefined, e);
      }
    }
  }

  /** USDC held by an account or contract. 0 for an account with no trustline. */
  async usdcBalance(address: string): Promise<bigint> {
    return (await this.usdcRead(address)) ?? 0n;
  }

  /** Whether `address` can be paid USDC: a G-account needs a trustline, or settling its cheque would fail. */
  async canReceiveUsdc(address: string): Promise<boolean> {
    return (await this.usdcRead(address)) !== undefined;
  }

  /** The USDC balance, or undefined when the account has no trustline (or doesn't exist). */
  private async usdcRead(address: string): Promise<bigint | undefined> {
    const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: BASE_FEE, networkPassphrase: this.net.passphrase })
      .addOperation(new Contract(this.net.usdc.contract).call("balance", new Address(address).toScVal()))
      .setTimeout(TX_TIMEOUT_S)
      .build();
    let sim: rpc.Api.SimulateTransactionResponse;
    try {
      sim = await withTimeout(this.server.simulateTransaction(tx), RPC_TIMEOUT_MS, "balance read");
    } catch (e) {
      throw toPostdatedError(undefined, e);
    }
    if (rpc.Api.isSimulationError(sim)) {
      if (/trustline|Error\(Contract, #13\)/i.test(sim.error)) return undefined;
      throw toPostdatedError(undefined, sim.error);
    }
    return BigInt(scValToNative(sim.result!.retval) as bigint);
  }

  async tapStash(): Promise<bigint> {
    return this.usdcBalance(this.net.contracts.tap);
  }

  async tapGrant(): Promise<bigint> {
    return BigInt(await this.read("tap", () => this.tap().grant()));
  }

  async poolState(): Promise<PoolState> {
    return this.read("pool", () => this.pool().state());
  }

  /** The pool's yearly rate on new cheques, in basis points (700 = 7.00%). Changes only for new cash-outs. */
  async poolRateBps(): Promise<number> {
    const c = await this.read("pool", () => this.pool().config());
    return Number(c.rate_bps);
  }

  /** The pool's terms: rate on new cheques, the fee's share of each discount, and the venue cap, in bps. */
  async poolTerms(): Promise<{ rateBps: number; feeBps: number; maxVenueBps: number; guardian: string }> {
    const c = await this.read("pool", () => this.pool().config());
    return { rateBps: Number(c.rate_bps), feeBps: Number(c.fee_bps), maxVenueBps: Number(c.max_venue_bps), guardian: c.guardian };
  }

  async getCheque(id: bigint): Promise<Cheque> {
    return this.read("cheque", () => this.cheque().get({ id }));
  }

  /** Many cheques in one request, in the order asked, read straight from the contract's storage. */
  async getCheques(ids: bigint[]): Promise<Cheque[]> {
    const contract = new Address(this.net.contracts.cheque).toScAddress();
    const keys = ids.map((id) =>
      xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
        contract,
        key: xdr.ScVal.scvVec([nativeToScVal("Cheque", { type: "symbol" }), nativeToScVal(id, { type: "u64" })]),
        durability: xdr.ContractDataDurability.persistent(),
      })),
    );
    const found = new Map<bigint, Cheque>();
    for (let i = 0; i < keys.length; i += MAX_LEDGER_KEYS) {
      const { entries } = await withTimeout(this.server.getLedgerEntries(...keys.slice(i, i + MAX_LEDGER_KEYS)), RPC_TIMEOUT_MS, "cheques read").catch((e) => {
        throw toPostdatedError("cheque", e);
      });
      for (const e of entries) {
        const c = scValToNative(e.val.contractData().val()) as Cheque;
        found.set(BigInt(c.id), c);
      }
    }
    return Promise.all(ids.map((id) => found.get(id) ?? this.getCheque(id)));
  }

  async accountExists(address: string): Promise<boolean> {
    try {
      await withTimeout(this.server.getAccount(address), RPC_TIMEOUT_MS, "account read");
      return true;
    } catch (e) {
      if (/not found/i.test(String((e as Error)?.message ?? e))) return false;
      throw toPostdatedError(undefined, e);
    }
  }

  // ---- classic setup ----------------------------------------------------

  /** Fund a new account from Friendbot: 15 s timeout, two retries 2 s apart. Returns the tx hash. */
  async friendbot(address: string): Promise<string> {
    const url = this.net.friendbotUrl;
    if (!url) throw new PostdatedError(`No Friendbot on ${this.net.name}`, "funding");
    let last: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(2000);
      try {
        const res = await fetch(`${url}/?addr=${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(15_000) });
        const body = (await res.json().catch(() => ({}))) as { hash?: string; id?: string; detail?: string };
        if (res.ok) return body.hash ?? body.id ?? "";
        if (/already funded|createAccountAlreadyExist/i.test(JSON.stringify(body))) return "";
        last = new Error(`Friendbot answered ${res.status}`);
      } catch (e) {
        last = e;
      }
    }
    throw new PostdatedError(`Friendbot is slow (${toPostdatedError(undefined, last).message}). Try again.`, "funding");
  }

  /** Sign and send a classic transaction through RPC and wait for it. Returns the hash. */
  async submitClassic(tx: Transaction): Promise<string> {
    let sent: rpc.Api.SendTransactionResponse;
    try {
      sent = await withTimeout(this.server.sendTransaction(tx), RPC_TIMEOUT_MS, "send");
    } catch (e) {
      throw toPostdatedError(undefined, e);
    }
    if (sent.status === "ERROR") {
      throw new PostdatedError(`Transaction refused: ${sent.errorResult?.result().switch().name ?? "error"}`, "network");
    }
    if (sent.status === "TRY_AGAIN_LATER") throw new PostdatedError("The network is busy. Try again.", "network");
    const deadline = Date.now() + TX_TIMEOUT_S * 1000;
    while (Date.now() < deadline) {
      await sleep(1000);
      const got = await withTimeout(this.server.getTransaction(sent.hash), RPC_TIMEOUT_MS, "transaction read").catch(() => undefined);
      if (!got || got.status === rpc.Api.GetTransactionStatus.NOT_FOUND) continue;
      if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return sent.hash;
      throw new PostdatedError(`Transaction ${sent.hash.slice(0, 8)} failed on chain`, "network");
    }
    throw new PostdatedError(`Transaction ${sent.hash.slice(0, 8)} was not confirmed in ${TX_TIMEOUT_S} s`, "network");
  }

  /**
   * One transaction from a funded account: create each new account with `startingXlm`,
   * and add a USDC trustline to every listed account (funder included).
   */
  async openWithTrustlines(funder: Keypair, others: Keypair[], startingXlm = "50"): Promise<string> {
    const account = await withTimeout(this.server.getAccount(funder.publicKey()), RPC_TIMEOUT_MS, "account read").catch((e) => {
      throw toPostdatedError(undefined, e);
    });
    const usdc = new Asset(this.net.usdc.code, this.net.usdc.issuer);
    const builder = new TransactionBuilder(account, {
      fee: String(Number(BASE_FEE) * (others.length * 2 + 1) * 10),
      networkPassphrase: this.net.passphrase,
    });
    for (const k of others) builder.addOperation(Operation.createAccount({ destination: k.publicKey(), startingBalance: startingXlm }));
    for (const k of [funder, ...others]) builder.addOperation(Operation.changeTrust({ asset: usdc, source: k.publicKey() }));
    const tx = builder.setTimeout(TX_TIMEOUT_S).build();
    tx.sign(funder, ...others);
    return this.submitClassic(tx);
  }

  /** Let an account hold USDC. A wallet gets five minutes to approve it. */
  async trustUsdc(who: Signer): Promise<string> {
    const address = who.publicKey();
    const account = await withTimeout(this.server.getAccount(address), RPC_TIMEOUT_MS, "account read").catch((e) => {
      throw toPostdatedError(undefined, e);
    });
    const tx = new TransactionBuilder(account, { fee: String(Number(BASE_FEE) * 10), networkPassphrase: this.net.passphrase })
      .addOperation(Operation.changeTrust({ asset: new Asset(this.net.usdc.code, this.net.usdc.issuer) }))
      .setTimeout(300)
      .build();
    if (!("signTransaction" in who)) {
      tx.sign(who);
      return this.submitClassic(tx);
    }
    const { signedTxXdr } = await who.signTransaction(tx.toXDR(), { networkPassphrase: this.net.passphrase, address });
    return this.submitClassic(TransactionBuilder.fromXDR(signedTxXdr, this.net.passphrase) as Transaction);
  }

  // ---- tap --------------------------------------------------------------

  /** Take this account's one grant of test USDC from the tap. */
  async claim(who: Signer): Promise<Sent<bigint>> {
    const r = await this.invoke("tap", who, () => this.tap(who).claim({ to: who.publicKey() }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  async hasClaimed(address: string): Promise<boolean> {
    return this.read("tap", () => this.tap().has_claimed({ who: address }));
  }

  // ---- cheques ----------------------------------------------------------

  /** The due timestamp for a cheque written now that falls due in `days` protocol days. */
  async dueIn(days: number): Promise<bigint> {
    return BigInt((await this.chainTime()) + Math.round(days * this.net.daySeconds) + LEDGER_SLACK_S);
  }

  /** Write a cheque: locks `amount` from the payer until `due`. Returns the cheque id. */
  async write(payer: Signer, p: { to: string; amount: bigint; due: bigint; memo: string }): Promise<Sent<bigint>> {
    const r = await this.invoke("cheque", payer, () =>
      this.cheque(payer).write({ payer: payer.publicKey(), to: p.to, amount: p.amount, due: p.due, memo: p.memo }),
      (id) => [BigInt(id)],
    );
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /**
   * Pay a team: one signature writes a cheque for every payment, or none if any is refused.
   * At most BATCH_LIMITS a call. Returns the ids in the order given.
   */
  async writeAll(payer: Signer, payments: { to: string; amount: bigint; due: bigint; memo: string }[]): Promise<Sent<bigint[]>> {
    const total = payments.reduce((sum, p) => sum + p.amount, 0n);
    const r = await this.invoke("batch", payer, () => this.batch(payer).write_all({ payer: payer.publicKey(), payments, total }), (ids) => ids.map(BigInt));
    return { hash: r.hash, value: r.value.map(BigInt) };
  }

  /** Release a cheque back to its payer. Only the holder can; anyone else gets NotHolder. */
  async release(holder: Signer, id: bigint): Promise<Sent<void>> {
    return this.invoke("cheque", holder, () => this.cheque(holder).release({ id, holder: holder.publicKey() }));
  }

  /**
   * Ask the live contract whether `signer` may release cheque `id`, without sending anything.
   * Returns the refusal (for a payer: NotHolder), or undefined if the contract would allow it.
   */
  async releaseRefusal(signer: Signer, id: bigint): Promise<PostdatedError | undefined> {
    return this.refusal("cheque", () => this.cheque(signer).release({ id, holder: signer.publicKey() }));
  }

  /** Ask the live contract whether `caller` could settle now, without sending. Returns the refusal (NotDue, NotOpen), or undefined. */
  async settleRefusal(caller: Signer, id: bigint): Promise<PostdatedError | undefined> {
    return this.refusal("cheque", () => this.cheque(caller).settle({ id }));
  }

  /**
   * The transaction that settled cheque `id`, whoever sent it, and when (Unix ms). Undefined if it isn't in the
   * last `sinceLedgers` ledgers, or the RPC hasn't indexed it yet.
   */
  async settledBy(id: bigint, sinceLedgers = 2_000): Promise<{ hash: string; at: number } | undefined> {
    try {
      const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
      const startLedger = Math.max(health.oldestLedger, health.latestLedger - sinceLedgers);
      const topics = [[topic("settled"), nativeToScVal(id, { type: "u64" }).toXDR("base64")]];
      const page = await withTimeout(this.server.getEvents({ startLedger, filters: [{ type: "contract", contractIds: [this.net.contracts.cheque], topics }], limit: 1 }), RPC_TIMEOUT_MS, "settled event read");
      const e = page.events[0];
      return e && { hash: e.txHash, at: Date.parse(e.ledgerClosedAt) };
    } catch (e) {
      throw toPostdatedError("cheque", e);
    }
  }

  /**
   * Send a call the contract refuses, so the refusal is on chain for anyone to open: a failed transaction that
   * moves nothing but its fee. Its footprint comes from reads of the same cheque, because a refused call simulates
   * without one, and covers no token balance. Returns the hash once testnet has recorded the refusal with error
   * `code`; undefined if it ended any other way.
   */
  async sendRefused(signer: Keypair, call: "release" | "settle" | "cash_now", id: bigint, code: number): Promise<string | undefined> {
    const me = signer.publicKey();
    const target = call === "cash_now" ? this.net.contracts.pool : this.net.contracts.cheque;
    const u64 = nativeToScVal(id, { type: "u64" });
    const who = new Address(me).toScVal();
    const args = call === "settle" ? [u64] : call === "release" ? [u64, who] : [who, u64, nativeToScVal(0n, { type: "i128" })];
    try {
      const send = async () => {
        const reads: sc.AssembledTransaction<unknown>[] = await withTimeout(
          Promise.all(call === "cash_now" ? [this.pool(signer).quote({ id }), this.pool(signer).settle_due({ max: 5 })] : [this.cheque(signer).get({ id })]),
          RPC_TIMEOUT_MS,
          "refusal reads",
        );
        const only = new Map<string, xdr.LedgerKey>();
        const write = new Map<string, xdr.LedgerKey>();
        let fee = 0n;
        const used = { cpu: 0, read: 0, write: 0 };
        for (const r of reads) {
          const sim = r.simulation;
          if (!sim || !rpc.Api.isSimulationSuccess(sim)) throw new PostdatedError("The reads for this refusal failed.", "network");
          const res = sim.transactionData.build().resources();
          used.cpu += res.instructions();
          used.read += res.diskReadBytes();
          used.write += res.writeBytes();
          fee += BigInt(sim.minResourceFee);
          for (const k of sim.transactionData.getReadOnly()) only.set(k.toXDR("base64"), k);
          for (const k of sim.transactionData.getReadWrite()) write.set(k.toXDR("base64"), k);
        }
        for (const k of write.keys()) only.delete(k);
        const invoke = new xdr.InvokeContractArgs({ contractAddress: new Address(target).toScAddress(), functionName: call, args });
        const auth = new xdr.SorobanAuthorizationEntry({
          credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
          rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(invoke), subInvocations: [] }),
        });
        const data = new SorobanDataBuilder()
          .setReadOnly([...only.values()])
          .setReadWrite([...write.values()])
          .setResources(used.cpu * 2 + 2_000_000, used.read * 2 + 2_000, used.write * 2 + 1_000)
          .setResourceFee(fee * 3n + 500_000n)
          .build();
        const account = await withTimeout(this.server.getAccount(me), RPC_TIMEOUT_MS, "account read");
        const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: this.net.passphrase })
          .addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(invoke), auth: call === "settle" ? [] : [auth] }))
          .setSorobanData(data)
          .setTimeout(TX_TIMEOUT_S)
          .build();
        tx.sign(signer);
        return withTimeout(this.server.sendTransaction(tx), RPC_TIMEOUT_MS, "send");
      };
      // A testnet node can be a few ledgers behind: it may not know this account's last transaction, or the account.
      let sent: rpc.Api.SendTransactionResponse | undefined;
      for (let n = 1; n <= MAX_TRIES && sent?.status !== "PENDING"; n++) {
        if (n > 1) await sleep(2000);
        sent = await send().catch((e) => {
          if (n === MAX_TRIES) throw e;
          return undefined;
        });
      }
      if (sent?.status !== "PENDING") return undefined;
      const deadline = Date.now() + TX_TIMEOUT_S * 1000;
      while (Date.now() < deadline) {
        await sleep(1000);
        const got = await withTimeout(this.server.getTransaction(sent.hash), RPC_TIMEOUT_MS, "transaction read").catch(() => undefined);
        if (!got || got.status === rpc.Api.GetTransactionStatus.NOT_FOUND) continue;
        if (got.status !== rpc.Api.GetTransactionStatus.FAILED) return undefined;
        // Only the refusal itself is worth showing: running out of a resource also ends as a failed transaction.
        if (got.diagnosticEventsXdr?.length && !got.diagnosticEventsXdr.some((e) => refusedWith(e, code))) return undefined;
        return sent.hash;
      }
      return undefined;
    } catch (e) {
      throw toPostdatedError(call === "cash_now" ? "pool" : "cheque", e);
    }
  }

  /** Settle a due cheque: pays the face amount to the current holder. Anyone can call it. */
  async settle(caller: Signer, id: bigint): Promise<Sent<void>> {
    return this.invoke("cheque", caller, () => this.cheque(caller).settle({ id }));
  }

  // ---- an agent's allowance ---------------------------------------------

  /** Put USDC in an allowance and let `agent`'s key write cheques with it, within these limits. Returns its id. */
  async openAllowance(owner: Signer, p: { agent: string; perCheque: bigint; perDay: bigint; expires: bigint; amount: bigint }): Promise<Sent<bigint>> {
    const r = await this.invoke("allowance", owner, () =>
      this.allowance(owner).open({ owner: owner.publicKey(), agent: p.agent, per_cheque: p.perCheque, per_day: p.perDay, expires: p.expires, amount: p.amount }),
      (id) => [BigInt(id)],
    );
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /** The owner adds USDC. The limits and end date don't change. */
  async topUpAllowance(owner: Signer, id: bigint, amount: bigint): Promise<Sent<void>> {
    return this.invoke("allowance", owner, () => this.allowance(owner).top_up({ id, amount }));
  }

  /**
   * The agent writes a cheque from its allowance, without its owner: one an hour. Going past a limit throws and moves
   * nothing; NeedsApproval means requestAsAgent is the way. Returns the cheque id.
   */
  async writeAsAgent(agent: Signer, allowance: bigint, p: { to: string; amount: bigint; due: bigint; memo: string }): Promise<Sent<bigint>> {
    const r = await this.invoke("allowance", agent, () => this.allowance(agent).write({ id: allowance, ...p }), (id) => [BigInt(id)]);
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /**
   * The agent asks its owner to approve 1 to 20 cheques or tabs. Moves no money. Each cheque is due `term` seconds after
   * the yes; `tab: true` makes one a tab, signed for by the agent's own key, and its term isn't used.
   * Replaces a request still waiting. Returns the request's number.
   */
  async requestAsAgent(agent: Signer, allowance: bigint, payments: { to: string; amount: bigint; term: bigint; memo: string; tab?: boolean }[]): Promise<Sent<bigint>> {
    const key = tabKey(agent.publicKey());
    const list = payments.map((p) => ({ ...p, tab: p.tab ? key : undefined }));
    const r = await this.invoke("allowance", agent, () => this.allowance(agent).request({ id: allowance, payments: list }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /** The owner says yes to exactly this request: every cheque in it is written and every tab opened, or none. Returns their ids in its order. */
  async approveRequest(owner: Signer, allowance: bigint, request: Pick<ApprovalRequest, "id" | "total">): Promise<Sent<bigint[]>> {
    const r = await this.invoke(
      "allowance",
      owner,
      () => this.allowance(owner).approve({ id: allowance, request: request.id, total: request.total }),
      (ids) => ids.map(BigInt),
    );
    return { hash: r.hash, value: r.value.map(BigInt) };
  }

  /** The owner says no. */
  async declineRequest(owner: Signer, allowance: bigint, request: bigint): Promise<Sent<void>> {
    return this.invoke("allowance", owner, () => this.allowance(owner).decline({ id: allowance, request }));
  }

  /** The last request made on each of these allowances, answered or not. */
  async lastRequests(allowances: bigint[]): Promise<Map<bigint, ApprovalRequest>> {
    if (!allowances.length) return new Map();
    try {
      const pages = await Promise.all(this.allowanceKeys("Request", allowances));
      return new Map(pages.flat().map(({ id, value }) => [id, value as ApprovalRequest]));
    } catch (e) {
      throw toPostdatedError("allowance", e);
    }
  }

  /** What the allowance contract stores under [name, id], read straight from the ledger. One promise a page. */
  private allowanceKeys(name: string, ids: bigint[]): Promise<{ id: bigint; value: unknown }[]>[] {
    const contract = new Address(this.net.contracts.allowance).toScAddress();
    const durability = xdr.ContractDataDurability.persistent();
    const key = (id: bigint) => xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key: xdr.ScVal.scvVec([nativeToScVal(name, { type: "symbol" }), nativeToScVal(id, { type: "u64" })]), durability }));
    const parts: bigint[][] = [];
    for (let i = 0; i < ids.length; i += MAX_LEDGER_KEYS) parts.push(ids.slice(i, i + MAX_LEDGER_KEYS));
    return parts.map(async (p) => {
      const r = await withTimeout(this.server.getLedgerEntries(...p.map(key)), RPC_TIMEOUT_MS, "allowances read");
      return r.entries.map((e) => ({ id: BigInt((scValToNative(e.val.contractData().key()) as [string, bigint])[1]), value: scValToNative(e.val.contractData().val()) as unknown }));
    });
  }

  /** The owner stops the agent for good and gets back what is left. Returns that amount. */
  async closeAllowance(owner: Signer, id: bigint): Promise<Sent<bigint>> {
    const r = await this.invoke("allowance", owner, () => this.allowance(owner).close({ id }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /** Send a returned cheque's money to the allowance's owner. Anyone can call it. */
  async reclaimReturned(caller: Signer, cheque: bigint): Promise<Sent<bigint>> {
    const r = await this.invoke("allowance", caller, () => this.allowance(caller).reclaim({ cheque }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  // ---- tabs, for payments too small for a cheque each ---------------------

  /**
   * The agent locks `amount` for one service, which it then pays with signTab, free and off chain. Counts as a cheque
   * for the whole amount in every limit: NeedsApproval means requestAsAgent with `tab: true`. Returns the tab's number.
   */
  async openTab(agent: Signer, allowance: bigint, p: { to: string; amount: bigint; memo: string }): Promise<Sent<bigint>> {
    const key = tabKey(agent.publicKey());
    const r = await this.invoke("allowance", agent, () => this.allowance(agent).open_tab({ id: allowance, key, ...p }), (id) => [BigInt(id)]);
    return { hash: r.hash, value: BigInt(r.value) };
  }

  async getTab(id: bigint): Promise<Tab> {
    return this.read("tab", () => this.tab().get({ id }));
  }

  /** Pay the service up to this signed total and keep the tab open. Returns what it was paid now. */
  async collectTab(caller: Signer, p: TabPayment): Promise<Sent<bigint>> {
    const r = await this.invoke("tab", caller, () => this.tab(caller).collect({ id: p.tab, last: toSigned(p) }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /**
   * The service collects its last total and closes the tab. The rest goes back to the payer's allowance. Once the
   * waiting period is over, or if the tab is closed already, anyone can, with no total. Returns the rest.
   */
  async endTab(caller: Signer, tab: bigint, last?: TabPayment): Promise<Sent<bigint>> {
    const r = await this.invoke("allowance", caller, () => this.allowance(caller).end_tab({ tab, last: last && toSigned(last) }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /** The agent or its owner wants the rest back. Returns when endTab works for anyone, in Unix seconds. */
  async leaveTab(who: Signer, tab: bigint): Promise<Sent<number>> {
    const r = await this.invoke("allowance", who, () => this.allowance(who).leave_tab({ who: who.publicKey(), tab }));
    return { hash: r.hash, value: Number(r.value) };
  }

  /** How long a service has to collect once its payer leaves, in real seconds. */
  async tabNotice(): Promise<number> {
    return Number(await this.read("tab", () => this.tab().notice()));
  }

  async getAllowance(id: bigint): Promise<Allowance> {
    return this.read("allowance", () => this.allowance().get({ id }));
  }

  /** This owner's or this agent's allowances, closed ones too, newest first. Looks through the newest 1,000. */
  async findAllowances(who: { owner?: string; agent?: string }): Promise<(Allowance & { id: bigint })[]> {
    const contract = new Address(this.net.contracts.allowance).toScAddress();
    const durability = xdr.ContractDataDurability.persistent();
    try {
      const instance = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract, key: xdr.ScVal.scvLedgerKeyContractInstance(), durability }));
      const self = await withTimeout(this.server.getLedgerEntries(instance), RPC_TIMEOUT_MS, "allowances read");
      const stored = self.entries[0]?.val.contractData().val().instance().storage() ?? [];
      const next = stored.find((e) => String(scValToNative(e.key())) === "NextId");
      if (!next) throw new Error("the allowance contract has no next number");
      const last = Number(scValToNative(next.val())) - 1;
      const ids = Array.from({ length: Math.min(last, MAX_ALLOWANCES) }, (_, i) => BigInt(last - i));
      const pages = await Promise.all(this.allowanceKeys("Allowance", ids));
      return pages
        .flatMap((p) => p.map((e) => ({ id: e.id, ...(e.value as Allowance) })))
        .filter((a) => (who.owner === undefined || a.owner === who.owner) && (who.agent === undefined || a.agent === who.agent))
        .sort((a, b) => (a.id > b.id ? -1 : 1));
    } catch (e) {
      throw toPostdatedError("allowance", e);
    }
  }

  /** What happened to these allowances in the week testnet remembers, oldest first. Takes some seconds. */
  async allowanceEvents(ids: bigint[]): Promise<AllowanceEvent[]> {
    return (await this.allowanceHistory(ids)).events;
  }

  /** The same, with every transaction of the tabs these allowances opened, oldest first. */
  async allowanceHistory(ids: bigint[]): Promise<{ events: AllowanceEvent[]; tabs: TabEvent[] }> {
    try {
      // The RPC takes at most five topics a filter.
      const topics = [["opened", "topped_up", "agent_wrote", "closed"], ["requested", "approved", "declined", "tab_opened", "tab_ended"]].map((names) => names.map((name) => [topic(name), "*"]));
      const { allowance: limits, tab } = this.net.contracts;
      const all = await this.weekOfEvents([
        ...topics.map((t) => ({ type: "contract" as const, contractIds: [limits], topics: t })),
        { type: "contract" as const, contractIds: [tab], topics: ["opened", "collected", "leaving", "closed"].map((name) => [topic(name), "*"]) },
      ]);
      const from = (contract: string) => all.filter((e) => e.contractId?.contractId() === contract);
      const events = from(limits).flatMap((e): AllowanceEvent[] => {
        const allowance = BigInt(scValToNative(e.topic[1]!) as bigint);
        if (!ids.includes(allowance)) return [];
        const v = scValToNative(e.value) as Record<string, bigint | string>;
        const at = { allowance, tx: e.txHash, at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000) };
        switch (String(scValToNative(e.topic[0]!))) {
          case "opened":
            return [{ ...at, kind: "opened", amount: BigInt(v.amount!), perCheque: BigInt(v.per_cheque!), perDay: BigInt(v.per_day!) }];
          case "topped_up":
            return [{ ...at, kind: "toppedUp", amount: BigInt(v.amount!) }];
          case "agent_wrote":
            return [{ ...at, kind: "wrote", amount: BigInt(v.amount!), cheque: BigInt(v.cheque!), to: String(v.to) }];
          case "tab_opened":
            return [{ ...at, kind: "tabOpened", amount: BigInt(v.amount!), tab: BigInt(v.tab!), to: String(v.to) }];
          case "tab_ended":
            return [{ ...at, kind: "tabEnded", amount: BigInt(v.returned!), tab: BigInt(v.tab!), paid: BigInt(v.paid!) }];
          case "requested":
          case "approved":
            return [{ ...at, kind: String(scValToNative(e.topic[0]!)) as "requested" | "approved", amount: BigInt(v.total!), request: BigInt(v.request!), count: Number(v.count!) }];
          case "declined":
            return [{ ...at, kind: "declined", amount: 0n, request: BigInt(v.request!) }];
          default:
            return [{ ...at, kind: "closed", amount: BigInt(v.returned!) }];
        }
      });
      const mine = new Set(events.flatMap((e) => (e.kind === "tabOpened" || e.kind === "tabEnded" ? [e.tab] : [])));
      const tabs = from(tab).flatMap((e): TabEvent[] => {
        const id = BigInt(scValToNative(e.topic[1]!) as bigint);
        if (!mine.has(id)) return [];
        const v = scValToNative(e.value) as Record<string, bigint>;
        const at = { tab: id, tx: e.txHash, at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000) };
        switch (String(scValToNative(e.topic[0]!))) {
          case "opened":
            return [{ ...at, kind: "opened", amount: BigInt(v.amount!) }];
          case "collected":
            return [{ ...at, kind: "collected", amount: BigInt(v.paid!) }];
          case "leaving":
            return [{ ...at, kind: "leaving", leaves: Number(v.leaves!) }];
          default:
            return [{ ...at, kind: "closed", amount: BigInt(v.returned!) }];
        }
      });
      return { events, tabs };
    } catch (e) {
      throw toPostdatedError("allowance", e);
    }
  }

  /** The most any owner can set, compiled into the contract. */
  async allowanceLimits(): Promise<AllowanceLimits> {
    return this.read("allowance", () => this.allowance().limits());
  }

  /** The largest cheque the limits leave room for right now, alone or with the owner's yes. */
  async availableTo(id: bigint): Promise<bigint> {
    return BigInt(await this.read("allowance", () => this.allowance().available({ id })));
  }

  // ---- pool -------------------------------------------------------------

  /**
   * What the pool would pay for cheque `id` right now. Never cache it: the price rises
   * every ledger as the due date nears, so a quote is a floor for `min_out`, not a promise.
   */
  async quote(id: bigint): Promise<Quote> {
    const q = await this.read("pool", () => this.pool().quote({ id }));
    return { price: BigInt(q.price), fee: BigInt(q.fee), face: BigInt(q.face), due: BigInt(q.due) };
  }

  /** Pool shares held by a saver. */
  async sharesOf(saver: string): Promise<bigint> {
    return BigInt(await this.read("pool", () => this.pool().shares({ saver })));
  }

  /**
   * What a saver's shares are worth right now, and their slice of the pool. An estimate: the pool
   * settles overdue cheques before paying out, so a withdrawal can pay slightly more.
   */
  async saverPosition(saver: string): Promise<{ shares: bigint; value: bigint; totalShares: bigint }> {
    const [shares, state] = await Promise.all([this.sharesOf(saver), this.poolState()]);
    const total = BigInt(state.total_shares);
    return { shares, totalShares: total, value: total > 0n ? (shares * BigInt(state.value)) / total : 0n };
  }

  /** Put `amount` into the pool for shares at the current share price. Returns the shares minted. */
  async deposit(saver: Signer, amount: bigint): Promise<Sent<bigint>> {
    const r = await this.invoke("pool", saver, () => this.pool(saver).deposit({ saver: saver.publicKey(), amount }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /**
   * Settle up to `max` overdue cheques the pool holds, oldest due first. Anyone can call it.
   * Returns how many it settled.
   */
  async settleDue(caller: Signer, max: number): Promise<Sent<number>> {
    // With nothing due, the call changes no state and simulates as a read: send nothing, settle nothing.
    const due = await this.read("pool", () => this.pool(caller).settle_due({ max }));
    if (Number(due) === 0) return { hash: "", value: 0 };
    const r = await this.invoke("pool", caller, () => this.pool(caller).settle_due({ max }));
    return { hash: r.hash, value: Number(r.value) };
  }

  /** The pool's record of a cheque it holds and hasn't settled yet, or null. */
  async held(id: bigint): Promise<{ cost: bigint; face: bigint; due: bigint } | null> {
    const h = await this.read("pool", () => this.pool().held({ id }));
    if (!h) return null;
    return { cost: BigInt(h.cost), face: BigInt(h.face), due: BigInt(h.due) };
  }

  /** Burn `shares` for their value now. Returns the USDC paid out. */
  async withdraw(saver: Signer, shares: bigint): Promise<Sent<bigint>> {
    const r = await this.invoke("pool", saver, () => this.pool(saver).withdraw({ saver: saver.publicKey(), shares }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /**
   * Sell cheque `id` to the pool now. The contract refuses with BelowMinOut if it would pay less
   * than `minOut`; pass a fresh quote's price. Returns the USDC paid to the holder.
   */
  async cashNow(holder: Signer, id: bigint, minOut: bigint): Promise<Sent<bigint>> {
    const r = await this.invoke("pool", holder, () => this.pool(holder).cash_now({ holder: holder.publicKey(), id, min_out: minOut }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /** Ask the live pool whether `signer` could cash cheque `id` now, without sending. Returns the refusal (NotHolder for anyone else), or undefined. */
  async cashRefusal(signer: Signer, id: bigint): Promise<PostdatedError | undefined> {
    return this.refusal("pool", () => this.pool(signer).cash_now({ holder: signer.publicKey(), id, min_out: 0n }));
  }

  // ---- the venue and the guardian -----------------------------------------

  /** The venue's Blend pool status: 0 and 1 active, 2 and 3 on ice, 4 and 5 frozen, 6 setup. */
  async venueStatus(): Promise<number> {
    const c = await this.read("venue", () => this.venue().get_config());
    return Number(c.status);
  }

  /** Borrowed over supplied for the pool's asset in the venue, 0 to 1. A mock venue lends nothing, so 0. */
  async venueUtilisation(): Promise<number> {
    const r = await this.read("venue", () => this.venue().get_reserve({ asset: this.net.usdc.contract }));
    const supplied = BigInt(r.data.b_supply) * BigInt(r.data.b_rate);
    if (supplied <= 0n) return 0;
    return Number((BigInt(r.data.d_supply) * BigInt(r.data.d_rate) * 1_000_000n) / supplied) / 1_000_000;
  }

  /** The address the pool accepts park calls from. */
  async poolGuardian(): Promise<string> {
    const c = await this.read("pool", () => this.pool().config());
    return c.guardian;
  }

  /** Guardian only: supply `amount` of the pool's spare cash to the venue while it is active. */
  async park(guardian: Keypair, amount: bigint): Promise<Sent<void>> {
    return this.invoke("pool", guardian, () => this.pool(guardian).park({ caller: guardian.publicKey(), amount }));
  }

  /** Pull up to `amount` back from the venue. The guardian any time; anyone once the venue isn't active. */
  async unpark(caller: Keypair, amount: bigint): Promise<Sent<bigint>> {
    const r = await this.invoke("pool", caller, () => this.pool(caller).unpark({ caller: caller.publicKey(), amount }));
    return { hash: r.hash, value: BigInt(r.value) };
  }

  /**
   * Ask the live pool whether the guardian at `guardian` could park `amount` now, without its key and
   * without sending anything. Returns the refusal (VenueNotActive while the venue is on ice), or undefined.
   */
  async parkRefusal(guardian: string, amount: bigint): Promise<PostdatedError | undefined> {
    return this.refusal("pool", () => new PoolClient(this.options(this.net.contracts.pool, undefined, guardian)).park({ caller: guardian, amount }));
  }

  /** Venue admin only: set the Blend pool status. */
  async setVenueStatus(admin: Keypair, status: number): Promise<Sent<void>> {
    const r = await this.invoke("venue", admin, () => this.venue(admin).set_status({ status }));
    return { hash: r.hash, value: undefined };
  }

  /** The pool's park and unpark events, newest first: what the guardian (or anyone) moved, and when. */
  async venueMoves({ limit = 20, sinceLedgers = RECENT_WINDOW_LEDGERS }: { limit?: number; sinceLedgers?: number } = {}): Promise<VenueMove[]> {
    try {
      const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
      const startLedger = Math.max(health.oldestLedger, health.latestLedger - sinceLedgers);
      const filters = [{ type: "contract" as const, contractIds: [this.net.contracts.pool], topics: [[topic("parked")], [topic("unparked")]] }];
      const out: VenueMove[] = [];
      let page = await withTimeout(this.server.getEvents({ startLedger, filters, limit: 200 }), RPC_TIMEOUT_MS, "pool events read");
      for (let n = 1; ; n++) {
        for (const e of page.events) {
          const v = scValToNative(e.value) as { amount?: bigint; by_guardian?: boolean };
          const kind = String(scValToNative(e.topic[0]!)) === "parked" ? "park" : "unpark";
          out.push({ kind, amount: BigInt(v?.amount ?? 0), byGuardian: kind === "park" || !!v?.by_guardian, tx: e.txHash, ledger: e.ledger, at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000) });
        }
        const at = Number(BigInt(page.cursor.split("-")[0] ?? "0") >> 32n);
        if (!page.cursor || at >= page.latestLedger || n >= RECENT_PAGES) break;
        page = await withTimeout(this.server.getEvents({ cursor: page.cursor, filters, limit: 200 }), RPC_TIMEOUT_MS, "pool events read");
      }
      return out.sort((a, b) => b.ledger - a.ledger).slice(0, limit);
    } catch (e) {
      throw toPostdatedError("pool", e);
    }
  }

  /**
   * The venue's status changes and the pool's park and unpark events, in no set order: agentRecord() pairs them
   * into drills. By default as far back as the RPC keeps events, about 7 days.
   */
  async agentEvents({ sinceLedgers }: { sinceLedgers?: number } = {}): Promise<AgentEvent[]> {
    const { pool, venue } = this.net.contracts;
    try {
      const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
      // A little after the oldest ledger, which may be dropped while this reads.
      const startLedger = Math.max(health.oldestLedger + 20, health.latestLedger - (sinceLedgers ?? health.latestLedger));
      const filters = [
        { type: "contract" as const, contractIds: [pool], topics: [[topic("parked")], [topic("unparked")]] },
        { type: "contract" as const, contractIds: [venue], topics: [[topic("set_status"), "**"]] },
      ];
      const out: AgentEvent[] = [];
      let page = await withTimeout(this.server.getEvents({ startLedger, filters, limit: 200 }), RPC_TIMEOUT_MS, "agent events read");
      for (let n = 1; ; n++) {
        for (const e of page.events) {
          const name = String(scValToNative(e.topic[0]!));
          const value = scValToNative(e.value) as unknown;
          const at = { tx: e.txHash, ledger: e.ledger, at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000) };
          if (name === "set_status") out.push({ kind: "status", status: Number(value), ...at });
          else {
            const v = value as { amount?: bigint; by_guardian?: boolean };
            const kind = name === "parked" ? "park" : "unpark";
            out.push({ kind, amount: BigInt(v?.amount ?? 0), byGuardian: kind === "park" || !!v?.by_guardian, ...at });
          }
        }
        const reached = Number(BigInt(page.cursor.split("-")[0] ?? "0") >> 32n);
        if (!page.cursor || reached >= page.latestLedger || n >= AGENT_PAGES) break;
        page = await withTimeout(this.server.getEvents({ cursor: page.cursor, filters, limit: 200 }), RPC_TIMEOUT_MS, "agent events read");
      }
      return out;
    } catch (e) {
      throw toPostdatedError("pool", e);
    }
  }

  /** The pool's newest deposit, withdrawal, cheque or venue move. Looks back about an hour, then about a day. */
  async lastPoolActivity(): Promise<PoolActivity | undefined> {
    try {
      const names = Object.entries(POOL_EVENTS);
      const pool = [this.net.contracts.pool];
      // The RPC takes at most five topic patterns per filter.
      const filters = [1, 2].map((n) => ({ type: "contract" as const, contractIds: pool, topics: names.filter(([, e]) => e.topics === n).map(([name]) => (n === 1 ? [topic(name)] : [topic(name), "*"])) }));
      const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
      for (const back of [720, RECENT_WINDOW_LEDGERS]) {
        let newest: PoolActivity | undefined;
        let page = await withTimeout(this.server.getEvents({ startLedger: Math.max(health.oldestLedger + 20, health.latestLedger - back), filters, limit: 200 }), RPC_TIMEOUT_MS, "pool events read");
        for (let n = 1; ; n++) {
          // Events come oldest first, and a transaction's own event after any it set off, so the last one wins.
          for (const e of page.events) newest = poolActivity(e.topic.map((x) => scValToNative(x) as unknown), scValToNative(e.value), { tx: e.txHash, ledger: e.ledger, at: Math.floor(Date.parse(e.ledgerClosedAt) / 1000) }) ?? newest;
          const reached = Number(BigInt(page.cursor.split("-")[0] ?? "0") >> 32n);
          if (!page.cursor || reached >= page.latestLedger || n >= RECENT_PAGES) break;
          page = await withTimeout(this.server.getEvents({ cursor: page.cursor, filters, limit: 200 }), RPC_TIMEOUT_MS, "pool events read");
        }
        if (newest) return newest;
      }
      return undefined;
    } catch (e) {
      throw toPostdatedError("pool", e);
    }
  }

  // ---- cheque events, followed from a cursor ------------------------------

  /**
   * Cheques written and closed since `cursor` (or in about the last day without one), oldest first.
   * Pass the returned cursor next time. `caughtUp` is false when more pages are waiting.
   */
  async chequeEvents(cursor?: string): Promise<ChequeEvents> {
    try {
      const filters = [{ type: "contract" as const, contractIds: [this.net.contracts.cheque], topics: [[topic("written"), "*"], [topic("settled"), "*"], [topic("released"), "*"]] }];
      const out: ChequeEvents = { written: [], closed: [], cursor, caughtUp: false };
      for (let n = 0; n < RECENT_PAGES && !out.caughtUp; n++) {
        let from: { cursor: string } | { startLedger: number };
        if (out.cursor) from = { cursor: out.cursor };
        else {
          const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
          from = { startLedger: Math.max(health.oldestLedger, health.latestLedger - RECENT_WINDOW_LEDGERS) };
        }
        const page = await withTimeout(this.server.getEvents({ ...from, filters, limit: 200 }), RPC_TIMEOUT_MS, "cheque events read");
        for (const e of page.events) {
          const id = BigInt(scValToNative(e.topic[1]!) as bigint);
          if (String(scValToNative(e.topic[0]!)) === "written") out.written.push({ id, due: Number((scValToNative(e.value) as { due: bigint }).due) });
          else out.closed.push(id);
        }
        if (!page.cursor) break;
        out.cursor = page.cursor;
        out.caughtUp = Number(BigInt(page.cursor.split("-")[0] ?? "0") >> 32n) >= page.latestLedger;
      }
      return out;
    } catch (e) {
      throw toPostdatedError("cheque", e);
    }
  }

  // ---- recent cheques ---------------------------------------------------

  /** Recent cheques, newest first, as `pd.cheques.recent({ state: "open" })`. */
  readonly cheques = { recent: (o: RecentOptions = {}) => this.recentCheques(o) };

  /** Everything that happens to a cheque: written, settled or released, and cashed at the pool. */
  private chequeFilters() {
    const { cheque, pool } = this.net.contracts;
    return [
      { type: "contract" as const, contractIds: [cheque], topics: [[topic("written"), "*"], [topic("settled"), "*"], [topic("released"), "*"]] },
      { type: "contract" as const, contractIds: [pool], topics: [[topic("cashed"), "*"]] },
    ];
  }

  /** Every event these filters match that testnet still remembers, about seven days, oldest first. Read a few parts at a time. */
  private async weekOfEvents(filters: rpc.Api.EventFilter[]): Promise<rpc.Api.EventResponse[]> {
    const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
    const starts: number[] = [];
    // The oldest ledger is about to leave the window, so start a little after it.
    for (let at = health.oldestLedger + 20; at <= health.latestLedger; at += HISTORY_PART) starts.push(at);
    const pages: rpc.Api.EventResponse[][] = starts.map(() => []);
    const read = async (startLedger: number) => {
      const endLedger = Math.min(startLedger + HISTORY_PART, health.latestLedger + 1);
      for (let n = 1; ; n++) {
        try {
          return await withTimeout(this.server.getEvents({ startLedger, endLedger, filters, limit: 10_000 }), 2 * RPC_TIMEOUT_MS, "events read");
        } catch (e) {
          if (n > MAX_TRIES) throw e;
          await sleep(1_500 * n);
        }
      }
    };
    let next = 0;
    const worker = async () => {
      for (let i = next++; i < starts.length; i = next++) pages[i] = (await read(starts[i]!)).events;
    };
    await Promise.all(Array.from({ length: HISTORY_READERS }, worker));
    return pages.flat();
  }

  /**
   * Every cheque written by or to these accounts that testnet still remembers, about seven days, newest first. The
   * whole contract's events are read for it, a few parts at a time, so it takes some seconds: show recentCheques first.
   */
  async chequeHistory(accounts: string[]): Promise<RecentCheque[]> {
    try {
      const filters = this.chequeFilters();
      const { cheque, pool } = this.net.contracts;
      const mine = new Map<bigint, Omit<RecentCheque, "cheque">>();
      const closed = new Map<bigint, string>();
      const cashed = new Map<bigint, { tx: string; price?: bigint }>();
      for (const e of await this.weekOfEvents(filters)) {
        const name = String(scValToNative(e.topic[0]!));
        const id = BigInt(scValToNative(e.topic[1]!) as bigint);
        const from = e.contractId?.contractId();
        if (from === cheque && name === "written") {
          const v = scValToNative(e.value) as { holder: string; payer: string };
          if (accounts.includes(v.holder) || accounts.includes(v.payer)) mine.set(id, { writeTx: e.txHash, ledger: e.ledger, writtenAt: Math.floor(Date.parse(e.ledgerClosedAt) / 1000), payee: v.holder });
        } else if (from === cheque) closed.set(id, e.txHash);
        else if (from === pool) cashed.set(id, { tx: e.txHash, price: (scValToNative(e.value) as { price?: bigint }).price });
      }
      const ids = [...mine.keys()].sort((a, b) => (a > b ? -1 : 1));
      const cheques = await this.getCheques(ids);
      return ids.map((id, i) => {
        const sale = cashed.get(id);
        return { cheque: cheques[i]!, ...mine.get(id)!, closeTx: closed.get(id), cashTx: sale?.tx, soldFor: sale?.price === undefined ? undefined : BigInt(sale.price) };
      });
    } catch (e) {
      throw toPostdatedError("cheque", e);
    }
  }

  /**
   * The newest cheques written on the cheque contract, read from its `written` events and then `getCheques`.
   * `keep` adds one cheque or some accounts' own cheques from the same window, however many are newer.
   * Bounded: at most RECENT_PAGES event pages and `limit × 4` cheque reads, so a busy contract can't stall it.
   */
  async recentCheques({ state = "any", limit = 6, sinceLedgers = RECENT_WINDOW_LEDGERS, keep }: RecentOptions = {}): Promise<RecentCheque[]> {
    try {
      const health = await withTimeout(this.server.getHealth(), RPC_TIMEOUT_MS, "RPC health read");
      const startLedger = Math.max(health.oldestLedger, health.latestLedger - sinceLedgers);
      const { cheque, pool } = this.net.contracts;
      const filters = this.chequeFilters();
      const seen = new Map<bigint, Omit<RecentCheque, "cheque">>();
      const payers = new Map<bigint, string | undefined>();
      const get = (id: bigint) => seen.get(id);
      let page = await withTimeout(this.server.getEvents({ startLedger, filters, limit: 200 }), RPC_TIMEOUT_MS, "cheque events read");
      for (let n = 1; ; n++) {
        for (const e of page.events) {
          const name = String(scValToNative(e.topic[0]!));
          const id = BigInt(scValToNative(e.topic[1]!) as bigint);
          const from = e.contractId?.contractId();
          if (from === cheque && name === "written") {
            const v = scValToNative(e.value) as { holder?: string; payer?: string };
            payers.set(id, v?.payer);
            seen.set(id, { writeTx: e.txHash, ledger: e.ledger, writtenAt: Math.floor(Date.parse(e.ledgerClosedAt) / 1000), payee: v?.holder ?? "" });
          } else if (get(id) && from === cheque && (name === "settled" || name === "released")) {
            get(id)!.closeTx = e.txHash;
          } else if (get(id) && from === pool && name === "cashed") {
            const v = scValToNative(e.value) as { price?: bigint };
            if (v?.price !== undefined) get(id)!.soldFor = BigInt(v.price);
            get(id)!.cashTx = e.txHash;
          }
        }
        // The RPC scans a limited ledger range per call, so a short page isn't the end: follow the
        // cursor (its high 32 bits are the ledger) until it reaches the latest ledger.
        const at = Number(BigInt(page.cursor.split("-")[0] ?? "0") >> 32n);
        if (!page.cursor || at >= page.latestLedger || n >= RECENT_PAGES) break;
        page = await withTimeout(this.server.getEvents({ cursor: page.cursor, filters, limit: 200 }), RPC_TIMEOUT_MS, "cheque events read");
      }
      const sorted = [...seen.entries()].sort(([a], [b]) => (a > b ? -1 : a < b ? 1 : 0));
      const newest = sorted.slice(0, limit * 3);
      const out: RecentCheque[] = [];
      for (let i = 0; i < newest.length && out.length < limit; i += limit) {
        const batch = newest.slice(i, i + limit);
        const cheques = await this.getCheques(batch.map(([id]) => id));
        cheques.forEach((c, j) => {
          if (out.length < limit && matches(c, state, pool)) out.push({ cheque: c, ...batch[j]![1] });
        });
      }
      if (keep) {
        const have = new Set(out.map((r) => BigInt(r.cheque.id)));
        const mine = (a?: string) => !!a && !!keep.accounts?.includes(a);
        const extra = sorted.filter(([id, r]) => !have.has(id) && (id === keep.id || mine(r.payee) || mine(payers.get(id))));
        // The one asked for by number comes first, so the cap can't drop it.
        extra.sort(([a], [b]) => Number(b === keep.id) - Number(a === keep.id));
        const kept = extra.slice(0, limit);
        const cheques = await this.getCheques(kept.map(([id]) => id));
        cheques.forEach((c, j) => matches(c, state, pool) && out.push({ cheque: c, ...kept[j]![1] }));
        out.sort((a, b) => Number(BigInt(b.cheque.id) - BigInt(a.cheque.id)));
      }
      return out;
    } catch (e) {
      throw toPostdatedError("cheque", e);
    }
  }
}

/** Whether a diagnostic event carries this contract error. */
const refusedWith = (e: xdr.DiagnosticEvent, code: number) =>
  e.event().body().v0().topics().some((v) => v.switch() === xdr.ScValType.scvError() && v.error().switch() === xdr.ScErrorType.sceContract() && v.error().contractCode() === code);

/** An event's first topic, as the RPC filter wants it. */
const topic = (name: string) => nativeToScVal(name, { type: "symbol" }).toXDR("base64");
/** About a day of testnet ledgers (5 s each), clamped to the RPC's retention window. */
const RECENT_WINDOW_LEDGERS = 17_280;
const RECENT_PAGES = 12;
/** Ledgers in one read of the history: the RPC scans about 10,000 at a time. */
const HISTORY_PART = 9_000;
/** Reads at once. More than this and the public RPC drops some. */
const HISTORY_READERS = 3;
/** The RPC scans about 10,000 ledgers a page, so its 7 days take 13. */
const AGENT_PAGES = 20;

export interface ChequeEvents {
  written: { id: bigint; /** Unix seconds. */ due: number }[];
  /** Settled or released. */
  closed: bigint[];
  cursor?: string;
  caughtUp: boolean;
}

export type ChequeState = "open" | "held" | "settled" | "released" | "any";

export interface RecentOptions {
  state?: ChequeState;
  limit?: number;
  /** How far back to look, in ledgers. */
  sinceLedgers?: number;
  /** Also include this cheque, and cheques written by or to these accounts: up to `limit` more. */
  keep?: { id?: bigint; accounts?: string[] };
}

export interface RecentCheque {
  cheque: Cheque;
  /** The transaction that wrote it: what the Cheque's MICR line links to. */
  writeTx: string;
  ledger: number;
  /** Unix seconds of the ledger that wrote it. */
  writtenAt: number;
  /** Who it was written to. The holder may since be the pool. */
  payee: string;
  /** The settle or release transaction, once there is one. */
  closeTx?: string;
  /** What the pool paid the holder, if it was cashed early. */
  soldFor?: bigint;
  /** The Cash now transaction, if it was cashed early. */
  cashTx?: string;
}

/** "open" is open with a person as holder; "held" is open with the pool as holder. */
function matches(c: Cheque, state: ChequeState, pool: string): boolean {
  switch (state) {
    case "any":
      return true;
    case "open":
      return c.status === Status.Open && c.holder !== pool;
    case "held":
      return c.status === Status.Open && c.holder === pool;
    case "settled":
      return c.status === Status.Settled;
    case "released":
      return c.status === Status.Released;
  }
}

export interface VenueMove {
  kind: "park" | "unpark";
  amount: bigint;
  /** False when someone other than the guardian pulled cash out of an unhealthy venue. */
  byGuardian: boolean;
  tx: string;
  ledger: number;
  /** Unix seconds of the ledger. */
  at: number;
}

/** Blend v2 statuses 0 and 1 are active. */
export const venueActive = (status: number) => status <= 1;
/** "active", "ice" (2 and 3), "frozen" (4 and 5) or "setup" (6). */
export function venueState(status: number): "active" | "ice" | "frozen" | "setup" {
  return status <= 1 ? "active" : status <= 3 ? "ice" : status <= 5 ? "frozen" : "setup";
}

export interface Quote {
  /** Paid to the holder. */
  price: bigint;
  /** Paid to the treasury; comes out of the savers' discount, not the holder's payout. */
  fee: bigint;
  /** What the cheque pays at its due date. */
  face: bigint;
  due: bigint;
}
