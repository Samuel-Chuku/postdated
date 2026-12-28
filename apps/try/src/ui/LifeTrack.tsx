import "./list.css";

export interface LifeStep {
  label: string;
  /** skipped: the cheque went past it, as when its holder waited for the date. move: the viewer's to take. */
  state: "done" | "skipped" | "move" | "todo";
}

/** A cheque's four steps: Written · Locked · Cash now? · Settles, each named for what happened once it has. */
export function LifeTrack({ steps, caption }: {
  steps: LifeStep[];
  /** "2 of 4 steps", for screen readers: it is written beside the title. */
  caption: string;
}) {
  const last = steps.reduce((a, s, i) => (s.state === "done" ? i : a), 0);
  return (
    <div className="pd-life" role="img" aria-label={`${caption}: ${steps.filter((s) => s.state === "done" || s.state === "skipped").map((s) => s.label).join(", ")}`}>
      <div className="pd-life__track">
        <span className="pd-life__fill" style={{ width: `${(last / (steps.length - 1)) * 100}%` }} />
        {steps.map((s, i) => (
          <span key={i} className={`pd-life__step is-${s.state}`} style={{ left: `${(i / (steps.length - 1)) * 100}%` }}>
            <span className="pd-life__dot" />
            <span className="pd-life__label">{s.label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
