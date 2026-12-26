// The landing page's live reads: recent cheques for the hero and How it works, and the pool.
// Every read has a deadline; past it the page shows specimens, never an empty space.
import { useEffect, useState } from "react";
import type { PoolState, Quote, RecentCheque } from "@postdated/sdk";
import { net, pd } from "../lib/net.ts";

/** After this, the cheques are drawn as specimens. */
const SPECIMEN_AFTER_MS = 6000;

export interface LandingData {
  /** undefined while reading; [] when the read failed or timed out. */
  recent?: RecentCheque[];
  pool?: PoolState;
  poolFailed?: boolean;
  /** The pool's terms, read from its contract: the quote widget prices with these. */
  terms?: { rateBps: number; feeBps: number };
  heroQuote?: Quote;
}

export type Pick = "open" | "held" | "settled" | "receipts";

export function useLanding(): LandingData & { pick: (kind: Pick) => RecentCheque | undefined } {
  const [d, setD] = useState<LandingData>({});
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => live && setD((x) => (x.recent ? x : { ...x, recent: [] })), SPECIMEN_AFTER_MS);
    pd.cheques
      .recent({ limit: 12 })
      .then((recent) => live && setD((x) => ({ ...x, recent })))
      .catch(() => live && setD((x) => ({ ...x, recent: x.recent ?? [] })));
    const loadPool = () =>
      pd
        .poolState()
        .then((pool) => live && setD((x) => ({ ...x, pool, poolFailed: false })))
        .catch(() => live && setD((x) => ({ ...x, poolFailed: !x.pool })));
    loadPool();
    pd.poolTerms()
      .then(({ rateBps, feeBps }) => live && setD((x) => ({ ...x, terms: { rateBps, feeBps } })))
      .catch(() => undefined);
    const poolTimer = setInterval(loadPool, 15_000);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(poolTimer);
    };
  }, []);

  const pool = net.contracts.pool;
  // Open cheques count only while they are still running: one past its date is waiting to be settled.
  const now = Date.now() / 1000;
  // "receipts": a cheque with the whole story on chain: written, cashed now, then settled.
  const pick = (kind: Pick) =>
    d.recent?.find((r) =>
      kind === "receipts"
        ? r.cheque.status === 1 && !!r.cashTx && !!r.closeTx && r.soldFor !== undefined
        : kind === "settled"
          ? r.cheque.status === 1
          : r.cheque.status === 0 && Number(r.cheque.due) > now && (kind === "held" ? r.cheque.holder === pool : r.cheque.holder !== pool),
    );

  // The hero's Cash now value climbs with the demo clock: re-quote once per demo day.
  const hero = pick("open");
  const heroId = hero?.cheque.id;
  useEffect(() => {
    if (heroId === undefined) return;
    let live = true;
    const read = () =>
      pd
        .quote(BigInt(heroId))
        .then((q) => live && setD((x) => ({ ...x, heroQuote: q })))
        .catch(() => undefined);
    read();
    const t = setInterval(read, net.daySeconds * 1000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [heroId]);

  return { ...d, pick };
}
