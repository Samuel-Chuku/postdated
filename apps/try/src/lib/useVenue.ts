// The venue as the chain sees it: its status, what the pool has parked there, and the latest moves.
import { useCallback, useEffect, useState } from "react";
import type { VenueMove } from "@postdated/sdk";
import { pd } from "./net.ts";

export interface VenueRead {
  status: number;
  parked: bigint;
  cash: bigint;
  value: bigint;
  held: number;
  moves: VenueMove[];
}

/** Polls every `ms` while `on`. `failed` is set when a read didn't answer; the last good read stays. */
export function useVenue(on: boolean, ms: number): { venue?: VenueRead; failed: boolean; refresh: () => void } {
  const [venue, setVenue] = useState<VenueRead | undefined>();
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const read = () =>
      Promise.all([pd.venueStatus(), pd.poolState(), pd.venueMoves({ limit: 5 })])
        .then(([status, s, moves]) => {
          if (!live) return;
          setVenue({ status, parked: BigInt(s.venue_value), cash: BigInt(s.cash), value: BigInt(s.value), held: Number(s.held), moves });
          setFailed(false);
        })
        .catch(() => live && setFailed(true));
    read();
    const timer = setInterval(read, ms);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [on, ms, tick]);
  return { venue, failed, refresh };
}
