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

export interface LiveFigures {
  tapStash?: bigint;
  poolValue?: bigint;
  poolHeld?: number;
  error?: boolean;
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
        tapStash: stash.status === "fulfilled" ? stash.value : undefined,
        poolValue: pool.status === "fulfilled" ? BigInt(pool.value.value) : undefined,
        poolHeld: pool.status === "fulfilled" ? pool.value.held : undefined,
        error: stash.status === "rejected" && pool.status === "rejected",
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

/**
 * A number that eases to its new value instead of jumping, for balances.
 * Works on bigint units; returns the value to show this frame.
 */
export function useTween(target: bigint | undefined, ms = 900): bigint | undefined {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (target === undefined || from.current === undefined || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = target;
      setShown(target);
      return;
    }
    const start = from.current;
    if (start === target) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const v = start + ((target - start) * BigInt(Math.round(e * 1000))) / 1000n;
      from.current = v;
      setShown(k >= 1 ? target : v);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return shown;
}

type Theme = "light" | "dark";

/** Light by default; dark only when the visitor picks it. Saved across visits. */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", theme === "dark" ? "#0E161C" : "#E4EBE3"));
    try {
      localStorage.setItem("postdated.theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);
  return [theme, setTheme];
}
