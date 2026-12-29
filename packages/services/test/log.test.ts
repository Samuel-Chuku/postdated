import { describe, expect, it } from "vitest";
import { errorLine } from "../src/log.ts";

describe("errorLine", () => {
  it("says what went wrong when the RPC throws a plain object", () => {
    expect(errorLine({ code: -32603, message: "could not reach the ledger" })).toBe("could not reach the ledger");
    expect(errorLine({ code: -1 })).toBe("unknown error");
  });

  it("keeps one line and never a URL, which can hold a key", () => {
    expect(errorLine(new Error("failed at https://rpc.test/key123 now\nstack"))).toBe("failed at <url> now");
    expect(errorLine("plain")).toBe("plain");
  });
});
