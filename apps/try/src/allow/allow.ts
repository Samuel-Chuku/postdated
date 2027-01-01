// The arithmetic and the link behind the agent page.
import { isAccountId, type AllowanceEvent, type AskedPayment, type TabEvent } from "@postdated/sdk";

/** Real seconds: an allowance guards a key, so it doesn't run on the demo clock. */
export const DAY = 86_400;
export const STEPS = [1, 7, 30, 90];

/** The agent's account from "#agent=G…". */
export function agentIn(hash: string): string | undefined {
  const a = new URLSearchParams(hash.replace(/^#/, "")).get("agent")?.trim();
  return a && isAccountId(a) ? a : undefined;
}

/** What a new allowance can hold: the wallet's own USDC, and what comes back from the one it replaces. */
export const refundable = (balance: bigint, old?: bigint) => balance + (old ?? 0n);

/** The owner kept the amount as it was, but less came back: use what came back. Any other amount stays as asked. */
export const least = (asked: bigint, back: bigint, before: bigint) => (asked === before && back < asked && back > 0n ? back : asked);

/** What the agent can still write in the current 24 hours, as the contract counts them. */
export function leftToday(a: { per_day: bigint; recent: readonly { at: bigint; amount: bigint }[] }, now: number): bigint {
  const spent = a.recent.filter((s) => Number(s.at) + DAY > now).reduce((sum, s) => sum + BigInt(s.amount), 0n);
  const left = BigInt(a.per_day) - spent;
  return left > 0n ? left : 0n;
}

/** Who gets more from one list than the owner allows in one cheque, and how much: a payment cut into pieces. */
export function overOne(payments: readonly Pick<AskedPayment, "to" | "amount">[], perCheque: bigint): [string, bigint][] {
  const sums = new Map<string, bigint>();
  for (const p of payments) sums.set(p.to, (sums.get(p.to) ?? 0n) + BigInt(p.amount));
  return [...sums].filter(([, sum]) => sum > perCheque);
}

export type Told = AllowanceEvent & { changed?: boolean; count?: number };
/** A change of limits is a close and an open a moment later. */
const CHANGE_S = 600;

/**
 * One agent's events as its owner knows them, newest first. A change of limits is one line, not a stop and a start, and
 * so are a request and its answer.
 */
export function tell(events: AllowanceEvent[]): Told[] {
  const out: Told[] = [];
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const before = out[out.length - 1];
    if (e.kind === "opened" && before?.kind === "closed" && e.at - before.at <= CHANGE_S) {
      out.pop();
      out.push({ ...e, changed: true });
    } else if (e.kind === "approved" || e.kind === "declined") {
      const i = out.findIndex((x) => x.kind === "requested" && x.allowance === e.allowance && x.request === e.request);
      const asked = i < 0 ? undefined : out.splice(i, 1)[0];
      // A no doesn't say what it was for; the request before it does.
      out.push(asked && e.kind === "declined" ? { ...e, count: asked.count, amount: asked.amount } : e);
    } else out.push(e);
  }
  return out.reverse();
}

/** A tab as one line of the activity, with its transactions inside. `at` is the newest of them. */
export interface TabLine {
  kind: "tab";
  tab: bigint;
  to?: string;
  held?: bigint;
  paid: bigint;
  /** Set once it's closed. */
  back?: bigint;
  at: number;
  tx: string;
  moves: TabEvent[];
}
export type Line = Exclude<Told, { kind: "tabOpened" | "tabEnded" }> | TabLine;

/** Everything about one tab becomes one line, newest line first. */
export function foldTabs(told: readonly Told[], all: readonly TabEvent[]): Line[] {
  const lines: Line[] = [];
  const done = new Set<bigint>();
  for (const e of told) {
    if (e.kind !== "tabOpened" && e.kind !== "tabEnded") {
      lines.push(e);
      continue;
    }
    if (done.has(e.tab)) continue;
    done.add(e.tab);
    const opened = told.find((x) => x.kind === "tabOpened" && x.tab === e.tab) as Extract<Told, { kind: "tabOpened" }> | undefined;
    const ended = told.find((x) => x.kind === "tabEnded" && x.tab === e.tab) as Extract<Told, { kind: "tabEnded" }> | undefined;
    const moves = all.filter((m) => m.tab === e.tab).sort((a, b) => a.at - b.at);
    const last = moves[moves.length - 1] ?? e;
    const closed = moves.find((m) => m.kind === "closed") as Extract<TabEvent, { kind: "closed" }> | undefined;
    const collected = moves.reduce((sum, m) => (m.kind === "collected" ? sum + m.amount : sum), 0n);
    lines.push({ kind: "tab", tab: e.tab, to: opened?.to, held: opened?.amount, paid: ended?.paid ?? collected, back: closed?.amount ?? ended?.amount, at: last.at, tx: last.tx, moves });
  }
  return lines.sort((a, b) => b.at - a.at);
}

/** A length of time in its two largest units, such as 1 hr 5 min. */
export function lasting(seconds: number, locale: string): string {
  const s = Math.max(0, Math.floor(seconds));
  const parts = ([["day", Math.floor(s / DAY)], ["hour", Math.floor((s % DAY) / 3_600)], ["minute", Math.floor((s % 3_600) / 60)], ["second", s % 60]] as const).map(([unit, n]) => ({ unit, n }));
  const largest = parts.findIndex((p) => p.n > 0);
  const first = largest < 0 ? 3 : largest;
  return parts
    .slice(first, first + 2)
    .map((p) => new Intl.NumberFormat(locale, { style: "unit", unit: p.unit, unitDisplay: "short" }).format(p.n))
    .join(" ");
}

/** Agents that have no allowance open any more, each once, by its newest one. Takes them newest first. */
export function past<A extends { agent: string; closed: boolean }>(all: readonly A[]): A[] {
  const seen = new Set(all.filter((a) => !a.closed).map((a) => a.agent));
  return all.filter((a) => !seen.has(a.agent) && !!seen.add(a.agent));
}

/** Where a tab stands. `now` is the chain's time. */
export const tabState = (x: { closed: boolean; leaves: bigint }, now: number): "open" | "closing" | "over" | "closed" =>
  x.closed ? "closed" : BigInt(x.leaves) === 0n ? "open" : Number(x.leaves) > now ? "closing" : "over";
