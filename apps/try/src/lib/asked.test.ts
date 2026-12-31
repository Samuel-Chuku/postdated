import { Keypair, usdc } from "@postdated/sdk";
import { expect, it } from "vitest";
import { requestIn, unanswered, type Asked } from "./asked.ts";
import { requestLink } from "@postdated/sdk/request";

const me = Keypair.random().publicKey();
const AT = 1_000_000_000;
const ask = (amount: string, memo: string, at = AT): Asked => ({ link: requestLink("https://x.test", { to: me, units: usdc(amount), days: 90, memo }), at });
const cheque = (amount: string, memo: string, writtenAt = AT / 1000 + 30, payee = me) => ({ payee, amount: usdc(amount), memo, writtenAt });

it("a link reads back as what was asked", () => {
  expect(requestIn(ask("250", "Logo").link)).toEqual({ to: me, units: usdc(250), days: 90, memo: "Logo" });
  expect(requestIn("https://x.test/write")).toBeUndefined();
});

it("a request waits until its own cheque is written", () => {
  const a = ask("250", "Logo");
  expect(unanswered([a], [])).toEqual([a]);
  expect(unanswered([a], [cheque("249", "Logo"), cheque("250", "Other"), cheque("250", "Logo", AT / 1000 - 600), cheque("250", "Logo", undefined, Keypair.random().publicKey())])).toEqual([a]);
  expect(unanswered([a], [cheque("250", "Logo")])).toEqual([]);
});

it("one cheque answers one request, the older one", () => {
  const [first, second] = [ask("20", "", AT), ask("20", "", AT + 1000)];
  expect(unanswered([second, first], [cheque("20", "")])).toEqual([second]);
});
