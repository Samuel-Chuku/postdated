import { useI18n, type Key } from "../i18n/index.tsx";

export const STOPS = ["accounts", "write", "cancel", "cash", "clock", "saver", "guardian", "bank"] as const;
export type Stop = (typeof STOPS)[number];
/** Stops that work on this build; the rest are shown as coming. */
export const LIVE_STOPS: Stop[] = ["accounts", "write", "cancel", "cash", "clock", "saver"];

/** The life of a cheque, as a row of stops. Done stops are ticked; the current one is lit. */
export function Rail({ current, done }: { current: Stop; done: Set<Stop> }) {
  const { t } = useI18n();
  const at = STOPS.indexOf(current);
  return (
    <nav className="rail" aria-label={t("rail.label")}>
      <ol className="rail__list">
        {STOPS.map((s, i) => {
          const state = done.has(s) ? "done" : s === current ? "current" : LIVE_STOPS.includes(s) ? "todo" : "later";
          return (
            <li key={s} className={`rail__stop rail__stop--${state}`} aria-current={s === current ? "step" : undefined}>
              <span className="rail__dot" aria-hidden="true">
                {state === "done" ? (
                  <svg viewBox="0 0 16 16">
                    <path d="M3.5 8.5l3 3 6-7" />
                  </svg>
                ) : (
                  i + 1
                )}
              </span>
              <span className="rail__name">{t(`rail.${s}` as Key)}</span>
              {i < STOPS.length - 1 && <span className={`rail__seg${i < at ? " is-done" : ""}`} aria-hidden="true" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
