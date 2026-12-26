import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatUsdc } from "./money.ts";
import { useUiText } from "./text.tsx";
import "./appbar.css";

const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** One figure in the sentence, counting up once on first show (M9). */
function Count({ units, lock }: { units: bigint; lock?: boolean }) {
  const ui = useUiText();
  const [shown, setShown] = useState<bigint>(reduce() ? units : 0n);
  const first = useRef(true);
  useEffect(() => {
    if (!first.current || reduce()) {
      setShown(units);
      return;
    }
    first.current = false;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 700);
      const k = 1 - (1 - p) ** 4;
      setShown(p >= 1 ? units : (units * BigInt(Math.round(k * 10_000))) / 10_000n);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [units]);
  return <strong className={`pd-stat__fig${lock ? " is-locked" : ""}`}>{formatUsdc(shown, ui.group, ui.decimal)}</strong>;
}

/**
 * The stat sentence (T2): one sentence with its figures in place. `text` has {name} slots; `figures`
 * fills them. A locked figure takes the lock colour.
 */
export function StatSentence({ text, figures, reading }: { text?: string; figures: Record<string, { units: bigint; lock?: boolean } | string>; reading: string }) {
  if (!text) return <p className="pd-stat is-reading">{reading}</p>;
  const parts: ReactNode[] = [];
  text.split(/(\{\w+\})/).forEach((bit, i) => {
    const m = /^\{(\w+)\}$/.exec(bit);
    const f = m ? figures[m[1]!] : undefined;
    if (f === undefined) parts.push(bit);
    else if (typeof f === "string") parts.push(<span key={i}>{f}</span>);
    else parts.push(<Count key={i} units={f.units} lock={f.lock} />);
  });
  return <p className="pd-stat">{parts}</p>;
}
