import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { ElicitRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Keypair, PostdatedError, Status, networkFrom, usdc, type Postdated } from "@postdated/sdk";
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
    getAllowance: async () => ({ balance: usdc("900"), per_cheque: usdc("100"), per_day: usdc("250"), expires: BigInt(NOW + 86_400), closed: false, recent: [] as { at: bigint; amount: bigint }[] }),
    availableTo: async () => usdc("100"),
    getCheque: vi.fn(async () => cheque()),
    quote: vi.fn(async () => ({ price: usdc("98"), fee: 1n, face: usdc("100"), due: BigInt(NOW + 120) })),
    recentCheques: async () => [
      { cheque: cheque(), payee: me },
      { cheque: cheque({ id: 8n, holder: other }), payee: other },
    ],
    allowanceEvents: vi.fn(async (): Promise<object[]> => []),
    writeAsAgent: vi.fn(async () => ({ value: 9n, hash: "ab".repeat(32) })),
    cashNow: vi.fn(async () => ({ value: usdc("98"), hash: "cd".repeat(32) })),
    settle: vi.fn(async () => ({ value: undefined, hash: "ef".repeat(32) })),
    ...over,
  };
}

async function connect(pd: ReturnType<typeof fake>, o: { agent?: Keypair; allowance?: bigint } = { agent, allowance: 1n }, owner: "yes" | "no" | "closes it" | "can't be asked" = "yes") {
  const client = new Client({ name: "test", version: "1" }, owner === "can't be asked" ? {} : { capabilities: { elicitation: { form: {} } } });
  const asked: string[] = [];
  if (owner !== "can't be asked")
    client.setRequestHandler(ElicitRequestSchema, async (r) => {
      asked.push(r.params.message);
      return owner === "closes it" ? { action: "cancel" } : { action: "accept", content: { approve: owner === "yes" } };
    });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer({ pd: pd as unknown as Postdated, site: "https://x.test", ...o }).connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0]!.text;
    return { error: !!r.isError, text, data: r.isError ? undefined : JSON.parse(text) };
  };
  return { client, call, asked };
}

const pay = { to: other, amount: "12.50", due_in_days: 30, memo: "Translate" };

describe("tools", () => {
  it("offers seven, and marks the ones that move money", async () => {
    const { tools } = await (await connect(fake())).client.listTools();
    expect(tools.map((t) => [t.name, t.annotations?.readOnlyHint])).toEqual([
      ["my_account", true],
      ["check_cheque", true],
      ["my_cheques", true],
      ["request_payment", true],
      ["write_cheque", false],
      ["write_cheques", false],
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
  const lines = [pay, { ...pay, amount: "20", memo: "Design" }];
  const limits = { balance: usdc("900"), per_cheque: usdc("100"), per_day: usdc("250"), expires: BigInt(NOW + 86_400), closed: false };
  const hoursAgo = (h: number, amount: string) => ({ at: BigInt(NOW - h * 3_600), amount: usdc(amount) });

  it("isn't needed for one cheque, and is for the next", async () => {
    const pd = fake();
    const { call, asked } = await connect(pd);
    await call("write_cheque", pay);
    expect(asked).toEqual([]);
    await call("write_cheque", { ...pay, memo: "More" });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`12.50 USDC to ${other}`);
    expect(asked[0]).toContain("already wrote a cheque in the last hour, 12.50 USDC");
    expect(pd.writeAsAgent).toHaveBeenCalledTimes(2);
  });
  it("is asked for even when the calls come at once, or the server was restarted", async () => {
    const pd = fake();
    const { call, asked } = await connect(pd);
    await Promise.all([1, 2, 3].map((n) => call("write_cheque", { ...pay, amount: String(n) })));
    expect(asked).toHaveLength(2);
    const fresh = await connect(fake({ getAllowance: async () => ({ ...limits, recent: [hoursAgo(0.5, "5")] }) }));
    await fresh.call("write_cheque", pay);
    expect(fresh.asked).toHaveLength(1);
  });
  it("catches one payment split over the day", async () => {
    const recent = [hoursAgo(5, "95")];
    const to = (who: string) => fake({ getAllowance: async () => ({ ...limits, recent }), allowanceEvents: vi.fn(async () => [{ kind: "wrote", allowance: 1n, tx: "", at: NOW - 5 * 3_600, amount: usdc("95"), cheque: 3n, to: who }]) });
    const split = await connect(to(other));
    await split.call("write_cheque", pay);
    expect(split.asked[0]).toContain("gets 107.50 USDC in 24 hours. Your limit for one cheque is 100.00");
    const someoneElse = await connect(to(me));
    await someoneElse.call("write_cheque", pay);
    expect(someoneElse.asked).toEqual([]);
  });
  it("writes nothing without a yes", async () => {
    for (const [owner, says] of [["no", /didn't approve/], ["closes it", /didn't approve/], ["can't be asked", /can't show them the question/]] as const) {
      const pd = fake();
      const { call } = await connect(pd, undefined, owner);
      await call("write_cheque", pay);
      expect((await call("write_cheque", { ...pay, memo: "More" })).text).toMatch(says);
      expect((await call("write_cheques", { payments: lines })).text).toMatch(says);
      expect(pd.writeAsAgent).toHaveBeenCalledTimes(1);
    }
  });
  it("covers a whole list at once, and warns about a split", async () => {
    const pd = fake();
    const { call, asked } = await connect(pd);
    const { data } = await call("write_cheques", { payments: [...lines, { ...pay, amount: "80", memo: "Rest" }] });
    expect(data.written).toHaveLength(3);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("3 cheques, 112.50 USDC in all");
    expect(asked[0]).toContain(`Careful: ${other} gets 112.50 USDC`);
  });
  it("isn't asked for what the limits refuse anyway, and no way round is offered", async () => {
    const pd = fake({ writeAsAgent: vi.fn(async () => Promise.reject(new PostdatedError("That's more than the owner allows for one cheque.", "contract", "allowance", 9, "OverChequeLimit"))) });
    const { call, asked } = await connect(pd);
    const one = await call("write_cheque", { ...pay, amount: "354" });
    expect(one.text).toMatch(/more than the owner allows for one cheque.*Don't split it/);
    for (const amounts of [["101", "5"], ["90", "90", "90"]]) expect((await call("write_cheques", { payments: amounts.map((amount) => ({ ...pay, amount })) })).text).toMatch(/owner allows.*Don't split it/);
    expect(asked).toEqual([]);
    expect(pd.writeAsAgent).toHaveBeenCalledTimes(1);
  });
  it("says what was written when a list stops halfway", async () => {
    const pd = fake();
    pd.writeAsAgent.mockResolvedValueOnce({ value: 9n, hash: "ab".repeat(32) }).mockRejectedValueOnce(new PostdatedError("not confirmed", "network"));
    const { data } = await (await connect(pd)).call("write_cheques", { payments: [...lines, { ...pay, memo: "Third" }] });
    expect([data.written.length, data.not_tried.length]).toEqual([1, 1]);
    expect(data.problem).toMatch(/not confirmed.*my_account/);
    expect(pd.writeAsAgent).toHaveBeenCalledTimes(2);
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
