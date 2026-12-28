// The story log's order and filter, pure so they can be tested. Rows arrive oldest first.
export type StoryWho = "payer" | "receiver" | "saver" | "guardian";
export type StoryOrder = "newest" | "oldest";
export const STORY_WHO: StoryWho[] = ["payer", "receiver", "saver", "guardian"];

export function arrange<T extends { who: StoryWho[] }>(rows: T[], order: StoryOrder, who?: StoryWho): T[] {
  const kept = who ? rows.filter((r) => r.who.includes(who)) : rows.slice();
  return order === "newest" ? kept.reverse() : kept;
}

/** Only the players who have done something, so a filter never comes up empty. */
export const playersIn = (rows: { who: StoryWho[] }[]) => STORY_WHO.filter((w) => rows.some((r) => r.who.includes(w)));
