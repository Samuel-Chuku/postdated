import { describe, expect, it } from "vitest";
import { clientIp } from "../src/server.ts";

const req = (headers: Record<string, string>, remoteAddress = "172.18.0.5") => ({ headers, socket: { remoteAddress } }) as Parameters<typeof clientIp>[1];

describe("client address for rate limits", () => {
  it("uses X-Real-IP from the proxy and ignores a forged X-Forwarded-For", () => {
    expect(clientIp(true, req({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4, 203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("never reads X-Forwarded-For, so a new forged value each time doesn't dodge the limit", () => {
    expect(clientIp(true, req({ "x-forwarded-for": "9.9.9.9" }))).toBe("172.18.0.5");
  });

  it("ignores every header when not behind a proxy", () => {
    expect(clientIp(false, req({ "x-real-ip": "203.0.113.7" }), )).toBe("172.18.0.5");
  });
});
