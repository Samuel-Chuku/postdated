import "./democlock.css";

/** `Demo clock · 1 day = 4 s · day 12`. Shown on every screen that shows a day number. Ticks by text only. */
export function DemoClock({ label, dayText }: { label: string; dayText?: string }) {
  return (
    <p className="pd-democlock">
      {label}
      {dayText && (
        <>
          {" · "}
          <span className="pd-democlock__day">{dayText}</span>
        </>
      )}
    </p>
  );
}
