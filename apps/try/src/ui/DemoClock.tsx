import { net } from "../lib/net.ts";
import "./democlock.css";

/** `Demo clock · 1 day = 4 s · day 12`. Shown on every screen that shows a day number. */
export function DemoClock({ day }: { day?: number }) {
  return (
    <p className="pd-democlock">
      Demo clock · 1 day = {net.daySeconds} s{day !== undefined && (
        <>
          {" "}· <span className="pd-democlock__day">day {day}</span>
        </>
      )}
    </p>
  );
}
