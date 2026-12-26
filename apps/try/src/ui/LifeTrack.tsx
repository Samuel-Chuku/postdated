import "./list.css";

/** A cheque's four steps: Written · Locked · Cash now? · Settles. Always paired with "2 of 4 steps". */
export function LifeTrack({ labels, done, move, caption, showCaption = true }: {
  labels: [string, string, string, string];
  /** How many steps are done, 0 to 4. */
  done: number;
  /** The viewer's move, if it is theirs: the index of that step. */
  move?: number;
  caption: string;
  /** Off where the same count is already written next to it (the drawer's title row). */
  showCaption?: boolean;
}) {
  return (
    <div className="pd-life" role="img" aria-label={`${caption}: ${labels.slice(0, done).join(", ")}`}>
      <div className="pd-life__track">
        <span className="pd-life__fill" style={{ width: `${(Math.max(0, done - 1) / 3) * 100}%` }} />
        {labels.map((l, i) => (
          <span key={l} className={`pd-life__step${i < done ? " is-done" : ""}${i === move ? " is-move" : ""}`} style={{ left: `${(i / 3) * 100}%` }}>
            <span className="pd-life__dot" />
            <span className="pd-life__label">{l}</span>
          </span>
        ))}
      </div>
      {showCaption && <p className="pd-life__caption">{caption}</p>}
    </div>
  );
}
