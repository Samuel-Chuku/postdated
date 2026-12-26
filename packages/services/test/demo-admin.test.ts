import { describe, expect, it } from "vitest";
import { PER_DAY, PER_IP_MS, RateLimit } from "../src/demo-admin.ts";

const t0 = Date.parse("2026-12-22T10:00:00Z");

describe("demo admin rate limit", () => {
  it("allows one change per 30 s per IP", () => {
    const l = new RateLimit();
    expect(l.take("a", t0)).toBe(0);
    expect(l.take("a", t0 + 1_000)).toBe(PER_IP_MS - 1_000);
    expect(l.take("b", t0 + 1_000)).toBe(0);
    expect(l.take("a", t0 + PER_IP_MS)).toBe(0);
  });

  it("allows 60 changes a day in total, then waits for midnight UTC", () => {
    const l = new RateLimit();
    for (let i = 0; i < PER_DAY; i++) expect(l.take(`ip${i}`, t0 + i)).toBe(0);
    expect(l.take("late", t0 + PER_DAY)).toBe(Date.parse("2026-12-23T00:00:00Z") - (t0 + PER_DAY));
    expect(l.take("late", Date.parse("2026-12-23T00:00:01Z"))).toBe(0);
  });
});
