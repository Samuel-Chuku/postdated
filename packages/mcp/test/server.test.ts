import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Answer, Keypair, PostdatedError, Status, networkFrom, usdc, type Postdated } from "@postdated/sdk";
import { readRequest } from "@postdated/sdk/request";
import { describe, expect, it, vi } from "vitest";
import testnet from "../../../deployments/testnet.json" with { type: "json" };
import { createServer } from "../src/server.ts";

const agent = Keypair.random();
const me = agent.publicKey();
const other = Keypair.random().publicKey();
const net = networkFrom(testnet);
const NOW = 1_000_000;
const cheque = (o: object = {}) => ({ id: 7n, payer: other, holder: me, amount: usdc("100"), due: BigInt(NOW + 120), status: Status.Open, memo: "Job", ...o });

function fake(over: Record<string, unknown> = {}) {
  return {
    net,
    chainTime: async () => NOW,
    dueIn: async (d: number) => BigInt(NOW + d * net.daySeconds),
    usdcBalance: async () => usdc("5"),
    canReceiveUsdc: vi.fn(async () => true),
    getAllowance: async () => ({ balance: usdc("900"), per_cheque: usdc("100"), per_day: usdc("250"), expires: BigInt(NOW + 86_400), closed: false, recent: [] as { at: bigint; amount: bigint }[], tabs: [] as bigint[] }),
    availableTo: async () => usdc("100"),
    getCheque: vi.fn(async () => cheque()),
    quote: vi.fn(async () => ({ price: usdc("98"), fee: 1n, face: usdc("100"), due: BigInt(NOW + 120) })),
    recentCheques: async () => [
      { cheque: cheque(), payee: me },
      { cheque: cheque({ id: 8n, holder: other }), payee: other },
    ],
    lastRequests: vi.fn(async () => new Map<bigint, object>()),
    requestAsAgent: vi.fn(async () => ({ value: 5n, hash: "12".repeat(32) })),
    writeAsAgent: vi.fn(async () => ({ value: 9n, hash: "ab".repeat(32) })),
    cashNow: vi.fn(async () => ({ value: usdc("98"), hash: "cd".repeat(32) })),
    settle: vi.fn(async () => ({ value: undefined, hash: "ef".repeat(32) })),
    ...over,
  };
}

async function connect(pd: ReturnType<typeof fake>, o: { agent?: Keypair; allowance?: bigint | (() => Promise<bigint | undefined>) } = { agent, allowance: 1n }) {
  const client = new Client({ name: "test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer({ pd: pd as unknown as Postdated, site: "https://x.test", ...o }).connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0]!.text;
    return { error: !!r.isError, text, data: r.isError ? undefined : JSON.parse(text) };
  };
  return { client, call };
}

const pay = { to: other, amount: "12.50", due_in_days: 30, memo: "Translate" };

describe("tools", () => {
  it("offers thirteen, and marks the ones that move money", async () => {
    const { tools } = await (await connect(fake())).client.listTools();
    expect(tools.map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([
      ["my_account", true],
      ["check_cheque", true],
      ["my_cheques", true],
      ["request_payment", true],
      ["write_cheque", false],
      ["write_cheques", false],
      ["check_request", true],
      ["open_tab", false],
      ["pay_from_tab", false],
      ["take_tab_payment", false],
      ["my_tabs", true],
      ["end_tab", false],
      ["cash_cheque", false],
    ]);
  });

  it("never lets the key out", async () => {
    const pd = fake();
    const { client, call } = await connect(pd);
    const seen = [JSON.stringify(await client.listTools()), JSON.stringify(client.getInstructions())];
    for (const [name, args] of [["my_account", {}], ["check_cheque", { cheque: "7" }], ["my_cheques", {}], ["request_payment", { amount: "5", due_in_days: 30 }], ["write_cheque", pay], ["cash_cheque", { cheque: "7" }]] as const) seen.push((await call(name, args)).text);
    expect(seen.join()).not.toContain(agent.secret());
  });

  it("hides the details of an unexpected error", async () => {
    const { call } = await connect(fake({ getCheque: async () => Promise.reject(new Error("fetch https://rpc.test/v1/KEY123 failed")) }));
    const r = await call("check_cheque", { cheque: "7" });
    expect(r.error).toBe(true);
    expect(r.text).not.toMatch(/KEY123|https/);
  });
});

describe("without a key", () => {
  it("still looks cheques up, and does nothing else", async () => {
    const { call } = await connect(fake(), {});
    expect((await call("check_cheque", { cheque: "7" })).data.money_is_locked).toBe(true);
    for (const [name, args] of [["my_account", {}], ["my_cheques", {}], ["write_cheque", pay], ["cash_cheque", { cheque: "7" }]] as const) expect((await call(name, args)).text).toMatch(/no key/);
  });
});

describe("check_cheque", () => {
  it("says whether the money is locked, for whom, and what it pays now", async () => {
    const { call } = await connect(fake());
    expect((await call("check_cheque", { cheque: 7 })).data).toMatchObject({ status: "locked", money_is_locked: true, payable_to_you: true, amount_usdc: "100.00", pays_now_usdc: "98.00", due_in: "30 days (120 seconds)" });
  });
  it("says so when it's paid, returned or someone else's", async () => {
    const of = async (o: object) => (await (await connect(fake({ getCheque: async () => cheque(o) }))).call("check_cheque", { cheque: "7" })).data;
    expect(await of({ status: Status.Settled })).toMatchObject({ status: "paid", money_is_locked: false });
    expect(await of({ status: Status.Released })).toMatchObject({ status: "returned to the payer", money_is_locked: false });
    expect(await of({ holder: other })).toMatchObject({ payable_to_you: false });
    expect(await of({ due: BigInt(NOW) })).toMatchObject({ status: "due", money_is_locked: true });
  });
  it("strips hidden characters from a stranger's memo", async () => {
    const { call } = await connect(fake({ getCheque: async () => cheque({ memo: "a\u202eb\u0000c" }) }));
    expect((await call("check_cheque", { cheque: "7" })).data.memo_from_payer).toBe("abc");
  });
});

it("my_cheques lists only cheques made out to me", async () => {
  const { data } = await (await connect(fake())).call("my_cheques");
  expect(data.cheques.map((c: { cheque: string }) => c.cheque)).toEqual(["7"]);
});

describe("request_payment", () => {
  it("makes a link the Write page reads back unchanged", async () => {
    const { data } = await (await connect(fake())).call("request_payment", { amount: "250.5", due_in_days: 30, memo: "Invoice 12" });
    expect(readRequest(new URL(data.link).hash)).toEqual({ to: me, units: usdc("250.5"), days: 30, memo: "Invoice 12" });
  });
  it("refuses what the page would refuse", async () => {
    const { call } = await connect(fake());
    expect((await call("request_payment", { amount: "0.5", due_in_days: 30 })).error).toBe(true);
    expect((await call("request_payment", { amount: "5", due_in_days: 31 })).error).toBe(true);
  });
});

describe("write_cheque", () => {
  it("writes from the allowance", async () => {
    const pd = fake();
    const r = await (await connect(pd)).call("write_cheque", pay);
    expect(r.data).toMatchObject({ cheque: "9", amount_usdc: "12.50", link: "https://x.test/cheques/9" });
    expect(pd.writeAsAgent).toHaveBeenCalledWith(agent, 1n, { to: other, amount: usdc("12.50"), due: BigInt(NOW + 120), memo: "Translate" });
  });
  it("sends the same cheque again only when told to", async () => {
    const pd = fake();
    const { call } = await connect(pd);
    await call("write_cheque", pay);
    expect((await call("write_cheque", { ...pay, amount: "12.5" })).text).toMatch(/already sent/);
    expect(pd.writeAsAgent).toHaveBeenCalledTimes(1);
    expect((await call("write_cheque", { ...pay, repeat: true })).error).toBe(false);
    expect((await call("write_cheque", { ...pay, memo: "Another job" })).error).toBe(false);
    expect(pd.writeAsAgent).toHaveBeenCalledTimes(3);
  });
  it("won't repeat one that may have landed, but may retry one the contract refused", async () => {
    const fails = (kind: "network" | "contract") => vi.fn(async () => Promise.reject(new PostdatedError("no", kind)));
    for (const [kind, sends] of [["network", 1], ["contract", 2]] as const) {
      const pd = fake({ writeAsAgent: fails(kind) });
      const { call } = await connect(pd);
      await call("write_cheque", pay);
      expect((await call("write_cheque", pay)).error).toBe(true);
      expect(pd.writeAsAgent).toHaveBeenCalledTimes(sends);
    }
  });
  it("sends nothing for a bad request", async () => {
    const pd = fake();
    const { call } = await connect(pd);
    for (const bad of [{ to: me }, { to: "GABC" }, { to: net.contracts.pool }, { amount: "0" }, { amount: "-5" }, { amount: "1e3" }, { due_in_days: 1 }, { due_in_days: 171 }, { memo: "x".repeat(65) }]) expect((await call("write_cheque", { ...pay, ...bad })).error, JSON.stringify(bad)).toBe(true);
    pd.canReceiveUsdc.mockResolvedValue(false);
    expect((await call("write_cheque", pay)).text).toMatch(/can't hold USDC/);
    expect(pd.writeAsAgent).not.toHaveBeenCalled();
    expect((await (await connect(pd, { agent })).call("write_cheque", pay)).text).toMatch(/no allowance/);
  });
  it("sends one at a time", async () => {
    let busy = 0;
    let most = 0;
    const pd = fake({
      writeAsAgent: vi.fn(async () => {
        most = Math.max(most, ++busy);
        await new Promise((r) => setTimeout(r, 5));
        busy--;
        return { value: 9n, hash: "ab".repeat(32) };
      }),
    });
    const { call } = await connect(pd);
    await Promise.all([1, 2, 3].map((n) => call("write_cheque", { ...pay, amount: String(n) })));
    expect([most, pd.writeAsAgent.mock.calls.length]).toEqual([1, 3]);
  });
});

describe("the owner's approval", () => {
  const refuse = (name: string, code: number, message = "no") => vi.fn(async () => Promise.reject(new PostdatedError(message, "contract", "allowance", code, name)));
  const lines = [pay, { ...pay, amount: "20", memo: "Design" }];
  const asked = lines.map((l) => ({ to: other, amount: usdc(l.amount), term: 120n, memo: l.memo, tab: false }));
  const wallet = { agent, allowance: async () => 1n };
  const request = (o: object = {}) => ({ id: 5n, at: BigInt(NOW - 60), payments: asked, total: usdc("32.50"), answer: Answer.Waiting, written: [], ...o });
  const withRequest = (o: object = {}, over: object = {}) => fake({ lastRequests: vi.fn(async () => new Map([[1n, request(o)]])), ...over });
  const link = `https://x.test/agent#agent=${me}`;

  it("is asked for in their wallet when the contract won't take a cheque alone", async () => {
    const pd = fake({ writeAsAgent: refuse("NeedsApproval", 19) });
    const { data } = await (await connect(pd, wallet)).call("write_cheque", pay);
    expect(data).toMatchObject({ written: false, request: "5", total_usdc: "12.50", approve_or_decline_at: link, payments: [{ to: other, amount_usdc: "12.50", due_in_days: 30, memo: "Translate" }] });
    expect(pd.requestAsAgent).toHaveBeenCalledWith(agent, 1n, [asked[0]]);
  });
  it("covers a whole list, which is never written by the tool itself", async () => {
    const pd = fake();
    const { data } = await (await connect(pd, wallet)).call("write_cheques", { payments: lines });
    expect(data).toMatchObject({ written: false, total_usdc: "32.50", approve_or_decline_at: link });
    expect(pd.requestAsAgent).toHaveBeenCalledWith(agent, 1n, asked);
    expect(pd.writeAsAgent).not.toHaveBeenCalled();
  });
  it("names the command when the owner's key is on this computer", async () => {
    const { data } = await (await connect(fake())).call("write_cheques", { payments: lines });
    expect(data.your_owner_answers_with).toContain("agent:requests");
    expect(data.approve_or_decline_at).toBeUndefined();
  });
  it("isn't asked for what the limits refuse anyway, and no way round is offered", async () => {
    const pd = fake({ writeAsAgent: refuse("OverChequeLimit", 9, "Over."), requestAsAgent: refuse("OverDayLimit", 10, "Over.") });
    const { call } = await connect(pd, wallet);
    expect((await call("write_cheque", { ...pay, amount: "354" })).text).toMatch(/^Over\. Nothing was written\. Don't split it/);
    expect(pd.requestAsAgent).not.toHaveBeenCalled();
    expect((await call("write_cheques", { payments: lines })).text).toMatch(/^Over\. Nothing was written\. Don't split it/);
  });
  it("is asked once: the same list again gives the same request", async () => {
    const pd = withRequest();
    const { data } = await (await connect(pd, wallet)).call("write_cheques", { payments: lines });
    expect(data).toMatchObject({ written: false, request: "5" });
    expect(pd.requestAsAgent).not.toHaveBeenCalled();
  });
  it("isn't bypassed by writing a waiting cheque alone later", async () => {
    const pd = withRequest({ payments: [asked[0]], total: usdc("12.50") });
    expect((await (await connect(pd, wallet)).call("write_cheque", pay)).data).toMatchObject({ written: false, request: "5" });
    expect(pd.writeAsAgent).not.toHaveBeenCalled();
  });
  it("keeps a waiting request unless told to replace it", async () => {
    const pd = withRequest();
    const { call } = await connect(pd, wallet);
    const next = { payments: [pay, pay] };
    expect((await call("write_cheques", next)).text).toMatch(/Request 5 is still waiting.*2 payments, 32\.50 USDC/);
    expect(pd.requestAsAgent).not.toHaveBeenCalled();
    expect((await call("write_cheques", { ...next, replace_request: true })).data.written).toBe(false);
    expect(pd.requestAsAgent).toHaveBeenCalledTimes(1);
  });
  it("is final: an approved list isn't paid twice, and a declined one isn't pressed", async () => {
    for (const [o, says] of [[{ answer: Answer.Approved, written: [21n, 22n] }, /already approved.*cheque 21, cheque 22/], [{ answer: Answer.Declined }, /declined exactly this/]] as const) {
      const pd = withRequest(o);
      const { call } = await connect(pd, wallet);
      expect((await call("write_cheques", { payments: lines })).text).toMatch(says);
      expect(pd.requestAsAgent).not.toHaveBeenCalled();
      expect((await call("write_cheques", { payments: lines, repeat: true })).error).toBe(false);
      expect((await call("write_cheques", { payments: [pay, pay] })).error).toBe(false);
      expect(pd.requestAsAgent).toHaveBeenCalledTimes(2);
    }
  });
  it("can be looked up", async () => {
    const of = async (pd: ReturnType<typeof fake>) => (await (await connect(pd, wallet)).call("check_request")).data;
    expect((await of(fake())).request).toMatch(/^none/);
    expect(await of(withRequest())).toMatchObject({ written: false, request: "5", approve_or_decline_at: link });
    expect(await of(withRequest({ answer: Answer.Approved, written: [21n, 22n] }))).toMatchObject({ answer: "approved", written: [{ cheque: "21", amount_usdc: "12.50" }, { cheque: "22", amount_usdc: "20.00" }] });
    expect(await of(withRequest({ answer: Answer.Declined }))).toMatchObject({ answer: "declined", written: false });
    expect((await of(withRequest({ at: BigInt(NOW - 7 * 86_400) }))).answer).toMatch(/none in 7 days/);
  });
});

describe("cash_cheque", () => {
  it("cashes early at the quote, or at the agent's own floor", async () => {
    const pd = fake();
    const { call } = await connect(pd);
    expect((await call("cash_cheque", { cheque: "7" })).data.paid_usdc).toBe("98.00");
    expect(pd.cashNow).toHaveBeenLastCalledWith(agent, 7n, usdc("98"));
    await call("cash_cheque", { cheque: "7", at_least: "99" });
    expect(pd.cashNow).toHaveBeenLastCalledWith(agent, 7n, usdc("99"));
  });
  it("collects the full amount once it's due", async () => {
    const pd = fake({ getCheque: async () => cheque({ due: BigInt(NOW) }) });
    expect((await (await connect(pd)).call("cash_cheque", { cheque: "7" })).data.paid_usdc).toBe("100.00");
    expect(pd.settle).toHaveBeenCalled();
    expect(pd.cashNow).not.toHaveBeenCalled();
  });
  it("refuses someone else's, a closed one, and more than it's worth", async () => {
    for (const [c, args] of [[{ holder: other }, {}], [{ status: Status.Settled }, {}], [{}, { at_least: "101" }]] as const) {
      const pd = fake({ getCheque: async () => cheque(c) });
      expect((await (await connect(pd)).call("cash_cheque", { cheque: "7", ...args })).error).toBe(true);
      expect(pd.cashNow).not.toHaveBeenCalled();
    }
  });
});
