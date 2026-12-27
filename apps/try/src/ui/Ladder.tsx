import { useState } from "react";
import { formatUsdc } from "./money.ts";
import { useUiText } from "./text.tsx";
import "./ladder.css";

export interface LadderItem {
  id: string;
  /** Days from today until it is due. */
  dueIn: number;
  amount: bigint;
  href?: string;
}

/**
 * The pool's cheques by due date over the next `span` days. Each is a column at its due day, its height
 * proportional to its amount. Paid cheques leave the ladder.
 */
export function Ladder({ items, span = 60, empty, todayLabel, dayLabel, itemLabel, height = 180 }: {
  items: LadderItem[];
  span?: number;
  empty: string;
  todayLabel: string;
  dayLabel: (n: number) => string;
  itemLabel: (i: LadderItem, amount: string) => string;
  height?: number;
}) {
  const ui = useUiText();
  const [focus, setFocus] = useState<string | undefined>();
  const shown = items.filter((i) => i.dueIn >= 0 && i.dueIn <= span);
  const max = shown.reduce((m, i) => (i.amount > m ? i.amount : m), 0n);
  const area = height - 40;
  // Same-day cheques stack.
  const stacks = new Map<number, LadderItem[]>();
  for (const i of shown) stacks.set(Math.round(i.dueIn), [...(stacks.get(Math.round(i.dueIn)) ?? []), i]);
  const pos = (d: number) => `${(d / span) * 100}%`;
  // A label every 10 days over 60; every 30 when the ladder stretches to a longer cheque.
  const step = span <= 60 ? 10 : 30;
  return (
    <div className="pd-ladder" style={{ height }}>
      <div className="pd-ladder__area" style={{ height: area + 16 }}>
        <span className="pd-ladder__today" style={{ left: 0 }}>
          <span className="pd-ladder__today-label">{todayLabel}</span>
        </span>
        {[...stacks.entries()].map(([d, list]) => {
          let bottom = 0;
          return list.map((i) => {
            const h = max > 0n ? Math.max(4, Math.round((Number(i.amount) / Number(max)) * (area - 24))) : 4;
            const el = (
              <a
                key={i.id}
                className="pd-ladder__bar"
                href={i.href}
                style={{ left: pos(d), bottom, height: h }}
                onMouseEnter={() => setFocus(i.id)}
                onMouseLeave={() => setFocus(undefined)}
                onFocus={() => setFocus(i.id)}
                onBlur={() => setFocus(undefined)}
                aria-label={itemLabel(i, formatUsdc(i.amount, ui.group, ui.decimal))}
              >
                {focus === i.id && <span className="pd-ladder__tip">{itemLabel(i, formatUsdc(i.amount, ui.group, ui.decimal))}</span>}
              </a>
            );
            bottom += h + 1;
            return el;
          });
        })}
        {shown.length === 0 && <p className="pd-ladder__empty">{empty}</p>}
      </div>
      <div className="pd-ladder__axis">
        {Array.from({ length: span / step + 1 }, (_, k) => (
          <span key={k} className="pd-ladder__day" style={{ left: pos(k * step) }}>
            {dayLabel(k * step)}
          </span>
        ))}
      </div>
    </div>
  );
}
