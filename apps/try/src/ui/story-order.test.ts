import { describe, expect, it } from "vitest";
import { arrange, playersIn, type StoryWho } from "./story-order.ts";

const row = (key: string, ...who: StoryWho[]) => ({ key, who });
const rows = [row("open", "payer", "receiver", "saver"), row("write", "payer", "receiver"), row("deposit", "saver"), row("cash", "receiver")];
const keys = (r: { key: string }[]) => r.map((x) => x.key);

describe("the story's order and filter", () => {
  it("puts the newest first, or the oldest, without changing the rows it was given", () => {
    expect(keys(arrange(rows, "newest"))).toEqual(["cash", "deposit", "write", "open"]);
    expect(keys(arrange(rows, "oldest"))).toEqual(["open", "write", "deposit", "cash"]);
    expect(keys(rows)).toEqual(["open", "write", "deposit", "cash"]);
  });

  it("keeps every row a player is part of", () => {
    expect(keys(arrange(rows, "newest", "receiver"))).toEqual(["cash", "write", "open"]);
  });

  it("offers only players who are in the story", () => {
    expect(playersIn(rows)).toEqual(["payer", "receiver", "saver"]);
  });
});
