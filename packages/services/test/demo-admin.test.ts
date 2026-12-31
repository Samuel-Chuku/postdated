import type { Keypair, Postdated } from "@postdated/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVE_STATUS, DemoAdmin, ICE_STATUS, PER_DAY, PER_IP_MS, RESTORE_MS, RETRY_MS, RateLimit, SET_BUDGET_MS } from "../src/demo-admin.ts";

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

describe("demo admin changes", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** A venue whose next sends land, or never answer. */
  function setup(...plan: "hang"[]) {
    const venue = { status: ACTIVE_STATUS };
    const pd = {
      venueStatus: async () => venue.status,
      setVenueStatus: (_: unknown, status: number) => {
        if (plan.shift()) return new Promise(() => undefined);
        venue.status = status;
        return Promise.resolve({ hash: "tx" });
      },
    };
    return { venue, admin: new DemoAdmin(pd as unknown as Postdated, {} as Keypair) };
  }

  it("is free again after a call that never answers", async () => {
    const { admin, venue } = setup("hang");
    const first = expect(admin.set("ice")).rejects.toThrow();
    await expect(admin.set("ice")).rejects.toThrow("already being sent");
    await vi.advanceTimersByTimeAsync(SET_BUDGET_MS);
    await first;
    expect((await admin.set("ice")).tx).toBe("tx");
    expect(venue.status).toBe(ICE_STATUS);
  });

  it("makes the venue active again by itself, and tries again when that fails", async () => {
    const { admin, venue } = setup();
    await admin.set("ice");
    await vi.advanceTimersByTimeAsync(RESTORE_MS);
    expect(venue.status).toBe(ACTIVE_STATUS);

    const flaky = setup();
    await flaky.admin.set("ice");
    const send = (flaky.admin as unknown as { pd: { setVenueStatus: unknown } }).pd;
    const real = send.setVenueStatus;
    send.setVenueStatus = () => Promise.reject(new Error("testnet said no"));
    await vi.advanceTimersByTimeAsync(RESTORE_MS);
    expect(flaky.venue.status).toBe(ICE_STATUS);
    send.setVenueStatus = real;
    await vi.advanceTimersByTimeAsync(RETRY_MS);
    expect(flaky.venue.status).toBe(ACTIVE_STATUS);
  });
});
