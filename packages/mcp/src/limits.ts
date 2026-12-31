// The limits an owner sets for an agent: from the command's options, or asked one at a time.
import { formatUsdc, usdc } from "@postdated/sdk";

export const DAY = 86_400;

export interface Limits {
  deposit: bigint;
  perCheque: bigint;
  perDay: bigint;
  /** When the agent has to stop, in seconds. */
  expires: bigint;
}

/** The contract's own limits, and what the owner can put in. */
export interface Most {
  deposit: bigint;
  perCheque: bigint;
  perDay: bigint;
  days: number;
}

export type Options = Partial<Record<"deposit" | "per-cheque" | "per-day" | "days", string>>;

function amount(text: string, most: bigint, what: string): bigint {
  let units: bigint;
  try {
    units = usdc(text.trim());
  } catch {
    throw new Error(`${what} must be an amount in USDC, such as 50 or 12.50`);
  }
  if (units <= 0n) throw new Error(`${what} must be more than zero`);
  if (units > most) throw new Error(`${what} can be at most ${formatUsdc(most)} USDC`);
  return units;
}

function perDay(text: string, most: bigint, perCheque: bigint): bigint {
  const units = amount(text, most, "the limit for 24 hours");
  if (units < perCheque) throw new Error(`the limit for 24 hours can't be less than one cheque, ${formatUsdc(perCheque)} USDC`);
  return units;
}

function until(text: string, most: number, now: number): bigint {
  const days = text.trim() === "" ? NaN : Number(text);
  if (!(days > 0)) throw new Error("the number of days must be more than zero");
  if (days > most) throw new Error(`it can run for at most ${most} days`);
  return BigInt(now + Math.floor(days * DAY));
}

/** What `options` say, and `start` for the rest. Throws before anything is sent when the contract would refuse it. */
export function fromOptions(options: Options, start: Limits, most: Most, now: number): Limits {
  const perCheque = options["per-cheque"] === undefined ? start.perCheque : amount(options["per-cheque"], most.perCheque, "a cheque");
  const next: Limits = {
    deposit: amount(options.deposit ?? formatUsdc(start.deposit), most.deposit, "the deposit"),
    perCheque,
    perDay: perDay(options["per-day"] ?? formatUsdc(start.perDay), most.perDay, perCheque),
    expires: options.days === undefined ? start.expires : until(options.days, most.days, now),
  };
  if (next.expires <= BigInt(now)) throw new Error("this allowance has ended: say how long the new one runs with --days");
  return next;
}

const plain = (units: bigint) => formatUsdc(units, 0);

/** Asks for each limit, with the most it can be and a value Enter accepts. A wrong answer is explained and asked again. */
export async function askLimits(ask: (question: string) => Promise<string>, say: (line: string) => void, start: Limits, most: Most, now: number): Promise<Limits> {
  async function one(question: string, suggested: string, read: (text: string) => bigint): Promise<bigint> {
    for (;;) {
      const text = (await ask(`${question} [${suggested}] `)).trim();
      try {
        return read(text || suggested);
      } catch (e) {
        say(`  ${e instanceof Error ? e.message : "try again"}`);
      }
    }
  }
  const least = (a: bigint, b: bigint) => (a < b ? a : b);
  const deposit = await one(`How much USDC can the agent use in total? Up to ${plain(most.deposit)}.`, plain(least(start.deposit, most.deposit)), (t) => amount(t, most.deposit, "the deposit"));
  const perCheque = await one(`The most for one cheque? Up to ${plain(most.perCheque)}.`, plain(start.perCheque), (t) => amount(t, most.perCheque, "a cheque"));
  const day = await one(`The most in any 24 hours? Up to ${plain(most.perDay)}.`, plain(start.perDay < perCheque ? perCheque : start.perDay), (t) => perDay(t, most.perDay, perCheque));
  const left = Number(start.expires) - now;
  const kept = left > 0 ? String(Math.max(0.1, Math.round((left / DAY) * 10) / 10)) : "30";
  // Enter keeps the exact end date, not the rounded number of days shown.
  const expires = await one(`For how many days? Up to ${most.days}.`, kept, (t) => (t === kept && left > 0 ? start.expires : until(t, most.days, now)));
  return { deposit, perCheque, perDay: day, expires };
}

export const same = (a: Limits, b: Limits) => a.deposit === b.deposit && a.perCheque === b.perCheque && a.perDay === b.perDay && a.expires === b.expires;

export function describe(l: Limits, now: number): string {
  const days = Math.round(((Number(l.expires) - now) / DAY) * 10) / 10;
  return `${formatUsdc(l.deposit)} test USDC, at most ${formatUsdc(l.perCheque)} a cheque and ${formatUsdc(l.perDay)} in any 24 hours, for ${days} ${days === 1 ? "day" : "days"}`;
}

/** One line for owner.env, so a change that stopped halfway can carry on. */
export const save = (l: Limits) => [l.deposit, l.perCheque, l.perDay, l.expires].join(",");
export function load(text: string | undefined): Limits | undefined {
  const m = /^(\d+),(\d+),(\d+),(\d+)$/.exec(text ?? "");
  return m ? { deposit: BigInt(m[1]!), perCheque: BigInt(m[2]!), perDay: BigInt(m[3]!), expires: BigInt(m[4]!) } : undefined;
}
