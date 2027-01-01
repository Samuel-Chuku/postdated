import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Answer, Keypair, PostdatedError, networkFrom, readTabPayment, usdc, type Postdated, type Tab, type TabPayment } from "@postdated/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import testnet from "../../../deployments/testnet.json" with { type: "json" };
import { fileBook, memoryBook, type Book } from "../src/book.ts";
import { createServer } from "../src/server.ts";

const net = networkFrom(testnet);
const NOW = 1_000_000;
const [buyer, seller] = [Keypair.random(), Keypair.random()];
const hash = "ab".repeat(32);

/** One tab on a pretend chain, number 4, with 5 USDC from the buyer for the seller. */
function chain(o: Partial<Tab> = {}) {
  const tab: Tab = { id: 4n, payer: net.contracts.allowance, key: buyer.rawPublicKey() as Buffer, to: seller.publicKey(), amount: usdc("5"), taken: 0n, leaves: 0n, closed: false, memo: "Answers", ...o };
  const pd = {
    net,
    chainTime: async () => NOW,
    canReceiveUsdc: async () => true,
    getAllowance: async () => ({ tabs: [4n] }),
    lastRequests: async () => new Map(),
    getTab: vi.fn(async () => ({ ...tab })),
    openTab: vi.fn(async () => ({ value: 4n, hash })),
    requestAsAgent: vi.fn(async () => ({ value: 5n, hash })),
    collectTab: vi.fn(async (_: unknown, p: TabPayment) => {
      const value = p.total - tab.taken;
      tab.taken = p.total;
      return { value, hash };
    }),
    endTab: vi.fn(async (_who: unknown, _tab: bigint, last?: TabPayment) => {
      tab.taken = last?.total ?? tab.taken;
      tab.closed = true;
      return { value: tab.amount - tab.taken, hash };
    }),
    leaveTab: vi.fn(async () => {
      tab.leaves = BigInt(NOW + 120);
      return { value: NOW + 120, hash };
    }),
  };
  return { tab, pd };
}

const closers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((c) => c()));
});
async function as(pd: object, agent: Keypair, book: Book = memoryBook(), o: object = {}) {
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer({ pd: pd as Postdated, site: "https://x.test", agent, allowance: agent === buyer ? 1n : undefined, book, ...o }).connect(a), client.connect(b)]);
  closers.push(() => client.close());
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0]!.text;
    return { error: !!r.isError, text, data: r.isError ? undefined : JSON.parse(text) };
  };
}

describe("open_tab", () => {
  const terms = { to: seller.publicKey(), amount: "5", memo: "Answers" };
  it("locks the amount for the service", async () => {
    const { pd } = chain();
    const call = await as(pd, buyer);
    expect((await call("open_tab", terms)).data).toMatchObject({ tab: "4", holds_usdc: "5.00", for: seller.publicKey() });
    expect(pd.openTab).toHaveBeenCalledWith(buyer, 1n, { to: seller.publicKey(), amount: usdc("5"), memo: "Answers" });
    expect((await call("open_tab", terms)).text).toMatch(/already sent/);
  });
  it("asks the owner when the agent can't alone", async () => {
    const { pd } = chain();
    pd.openTab.mockRejectedValue(new PostdatedError("no", "contract", "allowance", 19, "NeedsApproval"));
    const { data } = await (await as(pd, buyer))("open_tab", terms);
    expect(data).toMatchObject({ written: false, request: "5", payments: [{ kind: "a tab", amount_usdc: "5.00" }] });
    expect(data.payments[0]).not.toHaveProperty("due_in_days");
    expect(pd.requestAsAgent).toHaveBeenCalledWith(buyer, 1n, [{ to: seller.publicKey(), amount: usdc("5"), term: 0n, memo: "Answers", tab: true }]);
  });
  it("doesn't mix up a tab and a cheque with the same terms", async () => {
    const { pd } = chain();
    const payments = [{ to: seller.publicKey(), amount: usdc("5"), term: 0n, memo: "Answers", tab: undefined }];
    pd.openTab.mockRejectedValue(new PostdatedError("no", "contract", "allowance", 19, "NeedsApproval"));
    pd.lastRequests = async () => new Map([[1n, { id: 3n, at: BigInt(NOW), payments, total: usdc("5"), answer: Answer.Declined, written: [] }]]);
    expect((await (await as(pd, buyer))("open_tab", terms)).data).toMatchObject({ request: "5" });
  });
});

describe("paying from a tab", () => {
  it("adds up, survives a restart and never signs past the tab", async () => {
    const { pd, tab } = chain();
    const book = memoryBook();
    const total = async (amount: string) => {
      const r = await (await as(pd, buyer, book))("pay_from_tab", { tab: 4, amount });
      return r.error ? r.text : readTabPayment(r.data.payment)!.total;
    };
    expect(await total("0.01")).toBe(usdc("0.01"));
    expect(await total("0.02")).toBe(usdc("0.03"));
    tab.taken = usdc("4.90");
    expect(await total("0.05")).toBe(usdc("4.95"));
    expect(await total("0.06")).toMatch(/has 0.05 USDC left. Nothing was signed/);
    expect(await total("0.05")).toBe(usdc("5"));
  });
  it("never signs the same total for two calls at once", async () => {
    const { pd } = chain();
    const call = await as(pd, buyer);
    const all = await Promise.all([1, 2, 3].map(() => call("pay_from_tab", { tab: 4, amount: "0.01" })));
    expect(all.map((r) => r.data.total_so_far_usdc).sort()).toEqual(["0.01", "0.02", "0.03"]);
  });
  it("signs nothing for a tab that can't pay", async () => {
    for (const [o, says] of [[{ closed: true }, /closed/], [{ leaves: 9n }, /being closed/], [{ key: seller.rawPublicKey() as Buffer }, /isn't yours/]] as const)
      expect((await (await as(chain(o).pd, buyer))("pay_from_tab", { tab: 4, amount: "0.01" })).text).toMatch(says);
    expect((await (await as(chain().pd, buyer))("pay_from_tab", { tab: 4, amount: "0" })).text).toMatch(/more than zero/);
  });
});

describe("the service", () => {
  async function both(o: Partial<Tab> = {}) {
    const c = chain(o);
    const book = memoryBook();
    const [pay, work] = [await as(c.pd, buyer), await as(c.pd, seller, book)];
    const line = async (amount: string) => (await pay("pay_from_tab", { tab: 4, amount })).data.payment as string;
    return { ...c, book, pay, work, line };
  }
  it("works only for a payment that adds its price, once", async () => {
    const { work, line } = await both();
    const first = await line("0.01");
    expect((await work("take_tab_payment", { payment: first, price: "0.01" })).data).toMatchObject({ accepted: true, adds_usdc: "0.01", left_usdc: "4.99" });
    expect((await work("take_tab_payment", { payment: first, price: "0.01" })).text).toMatch(/^Not paid.*Don't do the work/);
    expect((await work("take_tab_payment", { payment: await line("0.01"), price: "0.02" })).text).toMatch(/the price is 0.02/);
    expect((await work("take_tab_payment", { payment: "tab.4.9.x", price: "0.01" })).text).toMatch(/isn't a payment/);
  });
  it("collects everything and sends the rest back", async () => {
    const { work, line, pd } = await both();
    for (let n = 0; n < 3; n++) await work("take_tab_payment", { payment: await line("0.50"), price: "0.50" });
    expect((await work("my_tabs")).data.tabs).toMatchObject([{ tab: "4", pays_you: true, earned_usdc: "1.50", collected_usdc: "0.00", state: "open" }]);
    expect((await work("end_tab", { tab: 4, keep_open: true })).data).toMatchObject({ collected_usdc: "1.50", still_open: true });
    expect((await work("end_tab", { tab: 4, keep_open: true })).text).toMatch(/nothing new/);
    await work("take_tab_payment", { payment: await line("1"), price: "1" });
    expect((await work("end_tab", { tab: 4 })).data).toMatchObject({ collected_usdc: "1.00", closed: true, went_back_to_the_payer_usdc: "2.50" });
    expect(pd.endTab.mock.lastCall![2]!.total).toBe(usdc("2.5"));
    expect((await work("end_tab", { tab: 4 })).text).toMatch(/closed already/);
  });
  it("collects by itself when the payer starts leaving, once", async () => {
    const { pd, book, line, work, pay } = await both();
    await work("take_tab_payment", { payment: await line("0.75"), price: "0.75" });
    await as(pd, seller, book, { watchMs: 5 });
    await new Promise((r) => setTimeout(r, 40));
    expect(pd.collectTab).not.toHaveBeenCalled();
    expect((await pay("end_tab", { tab: 4 })).data).toMatchObject({ closed: false });
    await vi.waitFor(() => expect(pd.collectTab).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 40));
    expect(pd.collectTab).toHaveBeenCalledTimes(1);
    expect((pd.collectTab.mock.lastCall![1] as TabPayment).total).toBe(usdc("0.75"));
  });
});

describe("the payer ending a tab", () => {
  it("waits for the service first, then brings the rest back", async () => {
    const { pd, tab } = chain();
    const call = await as(pd, buyer);
    expect((await call("end_tab", { tab: 4 })).data.next).toMatch(/again after it/);
    expect((await call("end_tab", { tab: 4 })).data.next).toMatch(/after that time/);
    expect(pd.leaveTab).toHaveBeenCalledTimes(1);
    expect(pd.endTab).not.toHaveBeenCalled();
    tab.leaves = BigInt(NOW);
    expect((await call("end_tab", { tab: 4 })).data).toMatchObject({ closed: true, came_back_usdc: "5.00" });
  });
  it("is only for its own tabs", async () => {
    const { pd } = chain({ key: Keypair.random().rawPublicKey() as Buffer });
    expect((await (await as(pd, buyer))("end_tab", { tab: 4 })).text).toMatch(/isn't yours/);
  });
});

it("the book is read back after a restart, and is empty for another contract", () => {
  const dir = mkdtempSync(join(tmpdir(), "postdated-book-"));
  try {
    const file = join(dir, "tabs.json");
    expect(fileBook(file, "C1").read()).toEqual({ signed: {}, got: {} });
    fileBook(file, "C1").write({ signed: { 4: "100" }, got: { 5: "tab.5.1.x" } });
    expect(fileBook(file, "C1").read()).toEqual({ signed: { 4: "100" }, got: { 5: "tab.5.1.x" } });
    expect(fileBook(file, "C2").read()).toEqual({ signed: {}, got: {} });
    expect(readFileSync(file, "utf8")).not.toContain(buyer.secret());
    // A broken file is an error, not a fresh start that would sign old totals again.
    writeFileSync(file, "{");
    expect(() => fileBook(file, "C1").read()).toThrow();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
