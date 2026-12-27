// A bank withdrawal through a Stellar anchor: sign in (SEP-10), the anchor's own form (SEP-24), one USDC
// payment, then its status until it completes. Import it from "@postdated/sdk/bank", on demand: the wallet
// library is large and only this step needs it. Keys stay with the caller; only signatures leave.
import { Asset, Memo, Operation, StrKey, TransactionBuilder, rpc, type Keypair } from "@stellar/stellar-sdk";
import { SigningKeypair, Wallet } from "@stellar/typescript-wallet-sdk";
import { formatUsdc, usdc } from "./amount.ts";
import { RPC_TIMEOUT_MS, withTimeout, type Postdated } from "./client.ts";
import { PostdatedError, toPostdatedError } from "./errors.ts";

/** The most SDF's test anchor takes in one withdrawal. Never pay more, whatever the anchor asks for. */
export const BANK_MAX = usdc(10);
const ANCHOR_TIMEOUT_MS = 15_000;
const POLL_MS = 3_000;
const WATCH_MS = 15 * 60_000;
/** How long a payment stays valid. After that it can't land, so it is safe to send another. */
const PAY_WINDOW_S = 60;

/** Saved by the caller after every change, so a retry or a reload carries on and never pays twice. */
export interface BankProgress {
  /** The anchor's transaction id and its form. */
  id?: string;
  url?: string;
  /** Set just before the payment is sent. */
  pay?: { hash: string; until: number; amount: string };
  /** The payment landed on Stellar. */
  paid?: boolean;
  /** The anchor's last status, word for word. */
  status?: string;
  /** What the anchor pays out after its fee, as it reports it. */
  out?: string;
  completed?: boolean;
}

/** The parts of the anchor's transaction this uses. */
export interface AnchorTx {
  status: string;
  amount_in?: string;
  amount_in_asset?: string;
  amount_out?: string;
  withdraw_anchor_account?: string;
  withdraw_memo?: string;
  withdraw_memo_type?: string;
}

export interface Anchor {
  start(): Promise<{ id: string; url: string }>;
  tx(id: string): Promise<AnchorTx>;
}

/** The anchor at `homeDomain`, signed in as `key` and again whenever its token runs out. */
export function testAnchor(key: Keypair, homeDomain: string, lang = "en"): Anchor {
  const anchor = Wallet.TestNet().anchor({ homeDomain });
  type Token = Awaited<ReturnType<Awaited<ReturnType<typeof anchor.sep10>>["authenticate"]>>;
  let token: Token | undefined;
  const call = <T>(what: string, run: () => Promise<T>) => withTimeout(run(), ANCHOR_TIMEOUT_MS, what);
  const signIn = async () =>
    (token ??= await call("The anchor's sign-in", async () => (await anchor.sep10()).authenticate({ accountKp: SigningKeypair.fromSecret(key.secret()) })));
  return {
    async start() {
      const authToken = await signIn();
      const r = await call("The anchor's form", () => anchor.sep24().withdraw({ assetCode: "USDC", authToken, lang, extraFields: { amount: "10" } }));
      if (!r.id || !r.url) throw fail("The anchor didn't give a form.", "AnchorForm");
      return { id: r.id, url: r.url };
    },
    async tx(id) {
      const read = async () => {
        const authToken = await signIn();
        return (await call("The anchor", () => anchor.sep24().getTransactionBy({ authToken, id }))) as unknown as AnchorTx;
      };
      try {
        return await read();
      } catch {
        token = undefined; // expired, or a slow answer: sign in again and ask once more
        return read();
      }
    },
  };
}

const ENDED = ["error", "refunded", "expired", "no_market", "too_small", "too_large"];
const fail = (message: string, name: string) => new PostdatedError(message, "network", undefined, undefined, name);

/** What the anchor asks for, checked before any money moves. */
export function checkPayment(t: AnchorTx, usdcAsset: { code: string; issuer: string }, balance: bigint): { to: string; amount: bigint; memo: Memo } {
  const asset = `stellar:${usdcAsset.code}:${usdcAsset.issuer}`;
  if (t.amount_in_asset && t.amount_in_asset !== asset) throw fail("The anchor asked for a different asset, so nothing was sent.", "AnchorAsset");
  const to = t.withdraw_anchor_account ?? "";
  if (!StrKey.isValidEd25519PublicKey(to)) throw fail("The anchor didn't give a valid account to pay, so nothing was sent.", "AnchorAccount");
  let amount: bigint;
  try {
    amount = usdc(t.amount_in ?? "");
  } catch {
    throw fail("The anchor didn't say how much to send, so nothing was sent.", "AnchorAmount");
  }
  if (amount <= 0n || amount > BANK_MAX) throw fail(`The anchor asked for ${formatUsdc(amount)} USDC, outside this step's limit, so nothing was sent.`, "AnchorAmount");
  if (amount > balance) throw fail("The account doesn't hold that much USDC, so nothing was sent.", "AnchorAmount");
  if (!t.withdraw_memo) throw fail("The anchor didn't give a memo, so nothing was sent.", "AnchorMemo");
  const memo =
    t.withdraw_memo_type === "id"
      ? Memo.id(t.withdraw_memo)
      : t.withdraw_memo_type === "hash"
        ? Memo.hash(Buffer.from(t.withdraw_memo, "base64").toString("hex"))
        : Memo.text(t.withdraw_memo);
  return { to, amount, memo };
}

export class BankWithdrawal {
  private stopped = false;

  constructor(
    private readonly pd: Postdated,
    private readonly key: Keypair,
    private readonly anchor: Anchor,
    private progress: BankProgress,
    private readonly save: (p: BankProgress) => void,
    private readonly sleep: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /** Stop watching and saving. A payment already sent still lands. */
  stop() {
    this.stopped = true;
  }

  private set(p: Partial<BankProgress>) {
    this.progress = { ...this.progress, ...p };
    if (!this.stopped) this.save(this.progress);
  }

  /** Sign in and get the anchor's form, unless this withdrawal already has one. */
  async open(): Promise<string> {
    if (this.progress.id && this.progress.url) return this.progress.url;
    try {
      const { id, url } = await this.anchor.start();
      if (new URL(url).protocol !== "https:") throw fail("The anchor's form isn't on a secure address.", "AnchorForm");
      this.set({ id, url, status: "incomplete" });
      return url;
    } catch (e) {
      throw toPostdatedError(undefined, e);
    }
  }

  /** Watch the anchor, pay it once when it asks, and return when it has paid out. Throws if it stops early. */
  async finish(): Promise<BankProgress> {
    const deadline = Date.now() + WATCH_MS;
    let misses = 0;
    while (!this.stopped) {
      let t: AnchorTx | undefined;
      try {
        t = await this.anchor.tx(this.progress.id!);
        misses = 0;
      } catch (e) {
        if (++misses >= 3) throw toPostdatedError(undefined, e);
      }
      if (this.stopped) break;
      if (t) {
        if (t.status !== this.progress.status) this.set({ status: t.status });
        if (t.status === "completed") {
          this.set({ completed: true, out: t.amount_out });
          break;
        }
        if (ENDED.includes(t.status)) throw fail(`The anchor stopped this withdrawal: ${t.status}.`, "AnchorStopped");
        if (t.status === "pending_user_transfer_start" && !this.progress.paid) await this.pay(t);
      }
      if (Date.now() > deadline) throw fail("The anchor didn't finish within 15 minutes.", "AnchorTimeout");
      await this.sleep(POLL_MS);
    }
    return this.progress;
  }

  private async pay(t: AnchorTx) {
    if (this.progress.pay && (await this.landed(this.progress.pay))) return this.set({ paid: true });
    if (this.stopped) return;
    const { net } = this.pd;
    const me = this.key.publicKey();
    const { to, amount, memo } = checkPayment(t, net.usdc, await this.pd.usdcBalance(me));
    const account = await withTimeout(this.pd.server.getAccount(me), RPC_TIMEOUT_MS, "account read").catch((e) => {
      throw toPostdatedError(undefined, e);
    });
    const until = (await this.pd.chainTime()) + PAY_WINDOW_S;
    const tx = new TransactionBuilder(account, { fee: "10000", networkPassphrase: net.passphrase, timebounds: { minTime: 0, maxTime: until } })
      .addOperation(Operation.payment({ destination: to, asset: new Asset(net.usdc.code, net.usdc.issuer), amount: formatUsdc(amount).replace(/,/g, "") }))
      .addMemo(memo)
      .build();
    tx.sign(this.key);
    if (this.stopped) return;
    // Saved before sending: whatever happens next, a retry looks for this payment first.
    this.set({ pay: { hash: tx.hash().toString("hex"), until, amount: amount.toString() } });
    await this.pd.submitClassic(tx);
    this.set({ paid: true });
  }

  /** Whether a payment sent earlier landed. False only once it failed or can no longer land. */
  private async landed(p: { hash: string; until: number }): Promise<boolean> {
    for (;;) {
      // The clock is read first: a payment missing after its window closed can't appear later.
      const over = (await this.pd.chainTime()) > p.until;
      const got = await withTimeout(this.pd.server.getTransaction(p.hash), RPC_TIMEOUT_MS, "payment read").catch((e) => {
        throw toPostdatedError(undefined, e);
      });
      if (got.status === rpc.Api.GetTransactionStatus.SUCCESS) return true;
      if (got.status === rpc.Api.GetTransactionStatus.FAILED || over) return false;
      await this.sleep(2_000);
    }
  }
}
