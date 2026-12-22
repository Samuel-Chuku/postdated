import { useEffect, useRef, useState } from "react";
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
