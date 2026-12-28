// The Guardian agent's record, worked out from chain events alone: each time the venue stopped being active,
// what the agent pulled out and how many ledgers it took.
import type { VenueMove } from "./client.ts";

export interface VenueStatusChange {
  kind: "status";
  status: number;
  tx: string;
  ledger: number;
  /** Unix seconds of the ledger. */
  at: number;
}

export type AgentEvent = VenueStatusChange | VenueMove;

export interface Moment {
  tx: string;
  ledger: number;
  at: number;
}

export interface Drill {
  /** The venue stopped being active. */
  ice: Moment;
  /** The first withdrawal after it, with everything pulled out while it lasted. */
  back?: Moment & { amount: bigint; byGuardian: boolean };
  /** The venue was active again. */
  over?: Moment;
  /** The agent's next loan, if it came soon after. */
  lent?: Moment & { amount: bigint };
}

export interface AgentRecord {
  /** Newest first. */
  drills: Drill[];
  /** Moves that belong to no drill, newest first. */
  moves: VenueMove[];
}

/** A loan this soon after the venue is active again (about a minute) closes the drill. */
const LENT_WITHIN_LEDGERS = 12;

const moment = (e: AgentEvent): Moment => ({ tx: e.tx, ledger: e.ledger, at: e.at });
/** Within one ledger: the status change first, then what it set off. */
const order = (e: AgentEvent) => (e.kind === "status" ? 0 : 1);

export function agentRecord(events: AgentEvent[]): AgentRecord {
  const drills: Drill[] = [];
  const moves: VenueMove[] = [];
  let open: Drill | undefined;
  let last: Drill | undefined;
  for (const e of [...events].sort((a, b) => a.ledger - b.ledger || order(a) - order(b))) {
    if (e.kind === "status") {
      if (e.status > 1) {
        if (!open) drills.push((open = { ice: moment(e) }));
      } else if (open) {
        open.over = moment(e);
        last = open;
        open = undefined;
      }
    } else if (e.kind === "unpark" && open) {
      open.back = open.back ? { ...open.back, amount: open.back.amount + e.amount } : { ...moment(e), amount: e.amount, byGuardian: e.byGuardian };
    } else if (e.kind === "park" && !open && last?.over && !last.lent && e.ledger - last.over.ledger <= LENT_WITHIN_LEDGERS) {
      last.lent = { ...moment(e), amount: e.amount };
    } else moves.push(e);
  }
  return { drills: drills.reverse(), moves: moves.reverse() };
}
