export type ChapterState = "locked" | "active" | "done";

export function Chapter({ n, title, state, summary, children }: { n: number; title: string; state: ChapterState; summary?: string; children: React.ReactNode }) {
  return (
    <section className={`chapter chapter--${state}`} aria-labelledby={`ch${n}`} aria-current={state === "active" ? "step" : undefined}>
      <div className="chapter__rail" aria-hidden="true">
        <span className="chapter__n">{state === "done" ? "✓" : n}</span>
      </div>
      <div className="chapter__body">
        <h2 id={`ch${n}`} className="chapter__title">
          <span className="sr-only">Step {n}{state === "done" ? ", done" : state === "locked" ? ", not yet" : ""}: </span>
          {title}
        </h2>
        {summary && <p className="chapter__summary">{summary}</p>}
        {children}
      </div>
    </section>
  );
}
