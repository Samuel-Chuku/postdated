import { useEffect, useRef, useState } from "react";
import { formatUsdc } from "@postdated/sdk";
import { pd } from "./net.ts";

/**
 * Ledger time, ticking locally. The offset to the chain is read once and refreshed
 * every minute, so a phone with a wrong clock still counts down to the right moment.
 */
export function useChainNow(): { now: number; synced: boolean } {
  const offset = useRef<number | undefined>(undefined);
  const [now, setNow] = useState(() => Date.now() / 1000);
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    let live = true;
    const sync = () =>
      pd
        .chainTime()
        .then((t) => {
          if (!live) return;
          // The latest ledger closed up to ~5 s ago; half a ledger is the best estimate.
          offset.current = t + 2.5 - Date.now() / 1000;
          setSynced(true);
        })
        .catch(() => undefined);
    sync();
    const resync = setInterval(sync, 60_000);
    const tick = setInterval(() => setNow(Date.now() / 1000 + (offset.current ?? 0)), 250);
    return () => {
      live = false;
      clearInterval(resync);
      clearInterval(tick);
    };
  }, []);
  return { now, synced };
}

export interface LiveFigures {
  tapStash?: string;
  poolValue?: string;
  poolHeld?: number;
  error?: string;
}

/** Public figures read straight from testnet, refreshed every 15 s. */
export function useLiveFigures(refreshKey: unknown): LiveFigures {
  const [figures, setFigures] = useState<LiveFigures>({});
  useEffect(() => {
    let live = true;
    const load = async () => {
      const [stash, pool] = await Promise.allSettled([pd.tapStash(), pd.poolState()]);
      if (!live) return;
      setFigures({
        tapStash: stash.status === "fulfilled" ? formatUsdc(stash.value) : undefined,
        poolValue: pool.status === "fulfilled" ? formatUsdc(BigInt(pool.value.value)) : undefined,
        poolHeld: pool.status === "fulfilled" ? pool.value.held : undefined,
        error: stash.status === "rejected" && pool.status === "rejected" ? "Testnet RPC didn't answer. Retrying." : undefined,
      });
    };
    load();
    const t = setInterval(load, 15_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [refreshKey]);
  return figures;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}
