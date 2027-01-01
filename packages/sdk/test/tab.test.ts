import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, test } from "vitest";
import { usdc } from "../src/amount.ts";
import { checkTabPayment, readTabPayment, signTab, tabMessage, tabPaymentText, type Tab } from "../src/tab.ts";

const payer = Keypair.random();
const me = Keypair.random().publicKey();
const contract = (n: number) => StrKey.encodeContract(Buffer.alloc(32, n));
const net = { passphrase: "Test SDF Network ; September 2015", contracts: { tab: contract(1) } } as never;
const tab = (o: Partial<Tab> = {}): Tab => ({ id: 4n, payer: contract(2), key: payer.rawPublicKey() as Buffer, to: me, amount: usdc("5"), taken: 0n, leaves: 0n, closed: false, memo: "", ...o });
const check = (p: ReturnType<typeof signTab>, o: { tab?: Partial<Tab>; had?: string; price?: string } = {}) => checkTabPayment(net, tab(o.tab), p, { me, had: usdc(o.had ?? "0"), price: usdc(o.price ?? "0.01") });
const sign = (total: string, id = 4n, key = payer) => signTab(net, key, id, usdc(total));

describe("a payment from a tab", () => {
  test("fits on one line and reads back the same", () => {
    const p = sign("0.03");
    expect(readTabPayment(` ${tabPaymentText(p)}\n`)).toEqual(p);
    for (const bad of ["", "tab.4.300000", "tab.x.300000.abc", tabPaymentText(p).slice(0, -1), `${tabPaymentText(p)}A`]) expect(readTabPayment(bad)).toBeUndefined();
  });
  test("is worth what it adds to the total before it", () => {
    expect(check(sign("0.01"))).toBe(usdc("0.01"));
    expect(check(sign("0.05"), { had: "0.03" })).toBe(usdc("0.02"));
    // Collected already counts too, even when the service forgot.
    expect(check(sign("2.01"), { tab: { taken: usdc("2") } })).toBe(usdc("0.01"));
    expect(check(sign("5"), { had: "4.99" })).toBe(usdc("0.01"));
  });
  test("is refused when it's used again, too small or over the tab", () => {
    expect(() => check(sign("0.03"), { had: "0.03" })).toThrow(/adds 0.00 USDC, and the price is 0.01/);
    expect(() => check(sign("0.01"), { had: "0.03" })).toThrow(/adds 0.00/);
    expect(() => check(sign("0.01"), { price: "0.02" })).toThrow(/the price is 0.02/);
    expect(() => check(sign("0.03"), { had: "0.03", price: "0" })).toThrow(/adds 0.00/);
    expect(() => check(sign("5.01"))).toThrow(/holds 5.00/);
  });
  test("is refused when the signature is for something else", () => {
    const moved = { ...sign("0.01"), total: usdc("0.02") };
    const elsewhere = signTab({ ...(net as object), contracts: { tab: contract(3) } } as never, payer, 4n, usdc("0.01"));
    const mainnet = signTab({ ...(net as object), passphrase: "Public Global Stellar Network ; September 2015" } as never, payer, 4n, usdc("0.01"));
    for (const p of [moved, elsewhere, mainnet, sign("0.01", 4n, Keypair.random())]) expect(() => check(p)).toThrow(/isn't the payer's/);
    expect(() => check(sign("0.01", 5n))).toThrow(/another tab/);
  });
  test("is refused on a tab that can't pay", () => {
    expect(() => check(sign("0.01"), { tab: { to: contract(9) } })).toThrow(/someone else/);
    expect(() => check(sign("0.01"), { tab: { closed: true } })).toThrow(/closed/);
    expect(() => check(sign("0.01"), { tab: { leaves: 99n } })).toThrow(/closing this tab/);
  });
  test("can't double as a transaction signature", () => {
    expect(tabMessage(net, 4n, 1n).length).toBeGreaterThan(32);
  });
});
