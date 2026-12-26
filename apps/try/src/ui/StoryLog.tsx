import { useState, type ReactNode } from "react";
import { Check, Ellipsis, ShieldCheck, X } from "lucide-react";
import { Id } from "./Id.tsx";
import "./story.css";

export interface StoryRow {
  key: string;
  /** done: a transaction landed · refused: an attempt the contract refused · held: a transaction held on chain · waiting. */
  mark: "done" | "refused" | "held" | "waiting";
  title: string;
  text: ReactNode;
  tx?: string;
  /** Shown instead of a tx (a refusal: "nothing moved"). */
  chip?: string;
}

const MARKS = {
  done: <Check size={14} strokeWidth={2.5} aria-hidden="true" />,
  refused: <ShieldCheck size={14} strokeWidth={1.75} aria-hidden="true" />,
  held: <X size={14} strokeWidth={2.5} aria-hidden="true" />,
  waiting: <Ellipsis size={14} strokeWidth={2} aria-hidden="true" />,
};

/** The run, read top to bottom: newest last. At most 8 rows until "Show all". */
export function StoryLog({ title, rows, empty, attempt, showAll, showFewer, summary, foot }: {
  title: string;
  rows: StoryRow[];
  empty: string;
  /** "Attempt ·", before a refused row's title. */
  attempt: string;
  showAll: (n: number) => string;
  showFewer: string;
  /** When the run is over: the summary panel. */
  summary?: { title: string; text: ReactNode };
  foot?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const shown = all || rows.length <= 8 ? rows : rows.slice(-8);
  return (
    <section className="pd-story" aria-label={title}>
      <h2 className="pd-story__title">{title}</h2>
      {rows.length === 0 ? (
        <p className="pd-story__empty">{empty}</p>
      ) : (
        <>
          {rows.length > 8 && (
            <button type="button" className="pd-story__more" onClick={() => setAll((a) => !a)}>
              {all ? showFewer : showAll(rows.length)}
            </button>
          )}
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
                <div className="pd-story__proof">{r.tx ? <Id value={r.tx} kind="tx" copy={false} /> : r.chip ? <span className="pd-story__chip">{r.chip}</span> : null}</div>
              </li>
            ))}
          </ol>
        </>
      )}
      {summary && (
        <div className="pd-story__summary">
          <p className="pd-story__summary-title">{summary.title}</p>
          <p className="pd-story__summary-text">{summary.text}</p>
        </div>
      )}
      {foot && <div className="pd-story__foot">{foot}</div>}
    </section>
  );
}
