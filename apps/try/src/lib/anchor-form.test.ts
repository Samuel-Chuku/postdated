import { describe, expect, it } from "vitest";
import { formLasts } from "./anchor-form.ts";

const link = (claims: object) => `https://anchor.test/?transaction_id=1&token=h.${btoa(JSON.stringify(claims)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")}.s`;

describe("the anchor's form link", () => {
  it("is reused while there is time to fill the form in", () => {
    expect(formLasts(link({ exp: 1600 }), 1_000_000)).toBe(true);
  });
  it("is replaced when it has run out or is about to", () => {
    expect(formLasts(link({ exp: 1100 }), 1_000_000)).toBe(false);
    expect(formLasts(link({ exp: 900 }), 1_000_000)).toBe(false);
  });
  it("is replaced when it can't be read", () => {
    expect(formLasts("https://anchor.test/?transaction_id=1")).toBe(false);
    expect(formLasts(link({}))).toBe(false);
  });
});
