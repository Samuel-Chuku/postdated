// When the watch speaks up, pure so it can be tested without a network.

export const WATCH_MS = 30 * 60_000;
/** While something stays broken, say so again this often. */
export const REMIND_MS = 6 * 60 * 60_000;

export interface Problem {
  name: string;
  why: string;
}
/** What Discord was last told. */
export interface Told {
  names: string[];
  at: number;
}
export interface Alert {
  text: string;
  /** Becomes the new state only once Discord has accepted the message. */
  told?: Told;
}

/** One message when something breaks, when something new breaks, every REMIND_MS while it lasts, and once when it's over. */
export function nextAlert(told: Told | undefined, problems: Problem[], now: number, site: string): Alert | undefined {
  if (!problems.length) return told ? { text: `Postdated is ready for visitors again: ${site}` } : undefined;
  const news = problems.some((p) => !told?.names.includes(p.name));
  if (told && !news && now - told.at < REMIND_MS) return undefined;
  const head = told && !news ? "Postdated still isn't ready for visitors" : "Postdated isn't ready for visitors";
  return {
    text: `${head}: ${site}\n${problems.map((p) => `- ${p.name}: ${p.why}`).join("\n")}`.slice(0, 1900),
    told: { names: problems.map((p) => p.name), at: now },
  };
}
