// The cheques of a list payment as the board under the step shows them: where each one is in its life, and which
// moves the contracts must refuse right now. Pure, so it can be tested.
import type { AttemptKind, Session, TeamCheque } from "../lib/session.ts";

export interface BoardCheque extends Omit<TeamCheque, "amount"> {
  amount: bigint;
  /** The story's own cheque: its buttons are in the step above. */
  story: boolean;
  /** Protocol days since it was written, up to its date. */
  day: number;
  /** Unix seconds. */
  due: number;
  state: "open" | "due" | "paid" | "returned";
  /** The pool bought it, for this much when known. */
  sold: boolean;
  soldFor?: bigint;
  payTx?: string;
}

export function boardOf(session: Session, now: number, daySeconds: number): BoardCheque[] {
  const { cheque, team } = session;
  if (!cheque || !team) return [];
  const start = cheque.due - cheque.days * daySeconds;
  return team.map((c) => {
    const story = c.id === cheque.id;
    const cash = story ? session.cash?.cash : c.cash;
    const closed = story ? session.settled : c.closed;
    const due = start + c.days * daySeconds;
    return {
      ...c,
      amount: BigInt(c.amount),
      story,
      due,
      day: Math.max(0, Math.min(c.days, Math.floor((now - start) / daySeconds))),
      state: closed ? (closed.holder === "payer" ? "returned" : "paid") : now >= due ? "due" : "open",
      sold: !!cash,
      soldFor: cash?.amount ? BigInt(cash.amount) : undefined,
      payTx: closed?.hash || cash?.hash || undefined,
    };
  });
}

/** What a visitor can try against this cheque that the contracts refuse. The story's cheque keeps the payer's cancel for step 4. */
export function attemptsOn(c: BoardCheque): AttemptKind[] {
  if (c.state === "returned") return [];
  if (c.state === "paid") return ["twice"];
  const takeBack: AttemptKind[] = c.story ? [] : ["takeback"];
  if (c.state === "due") return takeBack;
  return [...takeBack, c.sold ? "again" : c.to === "saver" ? "asReceiver" : "asSaver", "early"];
}
