import { useId, useState, type ReactNode } from "react";
import { Check, Ellipsis, Funnel, ShieldCheck, X } from "lucide-react";
import { Id } from "./Id.tsx";
import { arrange, playersIn, type StoryOrder, type StoryWho } from "./story-order.ts";
import "./fields.css";
import "./story.css";

export interface StoryRow {
  key: string;
  /** The players it concerns, for the filter. */
  who: StoryWho[];
  /** done: a transaction landed · refused: an attempt the contract refused · held: a transaction held on chain · waiting. */
  mark: "done" | "refused" | "held" | "waiting";
  title: string;
  text: ReactNode;
  tx?: string;
  /** A refusal: "nothing moved", beside its failed transaction when there is one. */
  chip?: string;
}

export interface StoryFilterText {
  /** The funnel's name. */
  button: string;
  order: string;
  newest: string;
  oldest: string;
  who: string;
  everyone: string;
  names: Record<StoryWho, string>;
}

const MARKS = {
  done: <Check size={14} strokeWidth={2.5} aria-hidden="true" />,
  refused: <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />,
  held: <X size={14} strokeWidth={2.5} aria-hidden="true" />,
  waiting: <Ellipsis size={14} strokeWidth={2} aria-hidden="true" />,
};

/** The run, newest first; the funnel turns it round or keeps one player's rows. At most 8 rows until "Show all". */
export function StoryLog({ title, rows, filter, empty, attempt, showAll, showFewer, summary, foot }: {
  title: string;
  /** Oldest first. */
  rows: StoryRow[];
  filter: StoryFilterText;
  empty: string;
  /** "Attempt ·", before a refused row's title. */
  attempt: string;
  showAll: (n: number) => string;
  showFewer: string;
  /** When the run is over: the summary panel. */
  summary?: { title: string; text: ReactNode; action?: ReactNode };
  foot?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<StoryOrder>("newest");
  const [picked, setPicked] = useState<StoryWho | undefined>();
  const panel = useId();
  const players = playersIn(rows);
  // Starting over can empty the picked player's rows: show everyone again.
  const who = picked && players.includes(picked) ? picked : undefined;
  const list = arrange(rows, order, who);
  const shown = all ? list : list.slice(0, 8);
  const changed = [who && filter.names[who], order === "oldest" && filter.oldest].filter(Boolean).join(" · ");
  const pick = <V,>(label: string, value: V, options: { value: V; label: string }[], set: (v: V) => void) => (
    <div className="pd-story__group">
      <span className="pd-story__label">{label}</span>
      <div className="pd-days" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button key={o.label} type="button" role="radio" aria-checked={o.value === value} className={`pd-days__seg${o.value === value ? " is-on" : ""}`} onClick={() => set(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <section className="pd-story" aria-label={title}>
      <div className="pd-story__top">
        <h2 className="pd-story__title">{title}</h2>
        {rows.length > 1 && (
          <button type="button" className={`pd-story__funnel${open ? " is-open" : ""}`} aria-label={filter.button} title={filter.button} aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}>
            {changed && <span>{changed}</span>}
            <Funnel size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}
      </div>
      {open && rows.length > 1 && (
        <div id={panel} className="pd-story__filter">
          {pick<StoryOrder>(filter.order, order, [{ value: "newest", label: filter.newest }, { value: "oldest", label: filter.oldest }], setOrder)}
          {pick<StoryWho | undefined>(filter.who, who, [{ value: undefined, label: filter.everyone }, ...players.map((w) => ({ value: w, label: filter.names[w] }))], setPicked)}
        </div>
      )}
      {summary && (
        <div className="pd-story__summary">
          <p className="pd-story__summary-title">{summary.title}</p>
          <p className="pd-story__summary-text">{summary.text}</p>
          {summary.action && <div className="pd-story__next">{summary.action}</div>}
        </div>
      )}
      {rows.length === 0 ? (
        <p className="pd-story__empty">{empty}</p>
      ) : (
        <>
          <ol className="pd-story__list">
            {shown.map((r) => (
              <li key={r.key} className={`pd-story__row pd-story__row--${r.mark}`}>
                <span className="pd-story__mark">{MARKS[r.mark]}</span>
                <div className="pd-story__body">
                  <p className="pd-story__head">
                    {r.mark === "refused" && <span className="pd-story__attempt">{attempt} </span>}
                    {r.title}
                  </p>
                  <p className="pd-story__text">{r.text}</p>
                </div>
                <div className="pd-story__proof">{r.chip && <span className="pd-story__chip">{r.chip}</span>}{r.tx && <Id value={r.tx} kind="tx" copy={false} />}</div>
              </li>
            ))}
          </ol>
          {list.length > 8 && (
            <button type="button" className="pd-story__more" onClick={() => setAll((a) => !a)}>
              {all ? showFewer : showAll(list.length)}
            </button>
          )}
        </>
      )}
      {foot && <div className="pd-story__foot">{foot}</div>}
    </section>
  );
}
