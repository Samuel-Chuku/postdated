// GET /api/health, GET /api/guardian, POST /api/demo/venue-status. node:http only.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Config } from "./config.ts";
import type { DemoAdmin, Wanted } from "./demo-admin.ts";
import type { Guardian } from "./guardian.ts";
import type { House } from "./house.ts";
import type { Keeper } from "./keeper.ts";
import type { Watch } from "./watch.ts";

const MAX_BODY = 1024;

export function server(cfg: Config, guardian: Guardian | undefined, admin: DemoAdmin | undefined, house?: House, watch?: Watch, keeper?: Keeper) {
  return createServer(async (req, res) => {
    cors(cfg, req, res);
    if (req.method === "OPTIONS") return send(res, 204);
    const path = (req.url ?? "/").split("?")[0];
    try {
      if (req.method === "GET" && path === "/api/health") {
        const v = guardian?.view;
        const fresh = !!v?.lastLoopAt && Date.now() - v.lastLoopAt < 30_000;
        return send(res, guardian && !fresh ? 503 : 200, {
          ok: !guardian || fresh,
          guardian: guardian ? { lastLoopAt: v?.lastLoopAt, lastError: v?.lastError } : "off",
          demoAdmin: admin ? "on" : "off",
          house: house ? { accounts: house.accounts, lastRunAt: house.lastRunAt, lastError: house.lastError, log: house.log.latest(10) } : "off",
          keeper: keeper ? { account: keeper.account, lastRunAt: keeper.lastRunAt, lastError: keeper.lastError, waiting: keeper.waiting, log: keeper.log.latest(10) } : "off",
          watch: watch ? { lastRunAt: watch.lastRunAt, problems: watch.problems, alerts: watch.alerts } : "off",
          venue: { id: cfg.net.contracts.venue, kind: cfg.net.venueKind, status: v?.status },
        });
      }
      if (req.method === "GET" && path === "/api/guardian") {
        if (!guardian) return send(res, 503, { error: "The guardian isn't running on this server." });
        return send(res, 200, {
          venue: { id: cfg.net.contracts.venue, kind: cfg.net.venueKind },
          ...guardian.view,
          restoreAt: admin?.restoreAt,
          log: guardian.log.latest(20),
        });
      }
      if (req.method === "POST" && path === "/api/demo/venue-status") {
        if (!admin) return send(res, 503, { error: "The demo admin isn't running on this server." });
        const body = await readBody(req);
        const wanted = (body as { status?: unknown } | undefined)?.status;
        if (wanted !== "ice" && wanted !== "active") return send(res, 400, { error: 'status must be "ice" or "active"' });
        const wait = admin.limit.take(clientIp(cfg.trustProxy, req), Date.now());
        if (wait > 0) {
          res.setHeader("retry-after", String(Math.ceil(wait / 1000)));
          return send(res, 429, { error: "One change every 30 seconds.", retryAfter: Math.ceil(wait / 1000) });
        }
        return send(res, 200, await admin.set(wanted as Wanted));
      }
      return send(res, 404, { error: "not found" });
    } catch (e) {
      const message = e instanceof Error ? e.message.split("\n")[0]!.replace(/https?:\/\/\S+/g, "<url>").slice(0, 200) : "failed";
      return send(res, e instanceof BodyError ? 400 : 502, { error: message });
    }
  });
}

class BodyError extends Error {}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new BodyError("body over 1 KB"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined);
      } catch {
        reject(new BodyError("body is not JSON"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * The visitor's address for rate limiting. Behind the reverse proxy (TRUST_PROXY=1) it's X-Real-IP, which the
 * proxy overwrites with the address it saw. Never X-Forwarded-For: the proxy appends to it, so a visitor
 * controls its first entry and could dodge the limit by sending a new one each time.
 */
export function clientIp(trustProxy: boolean, req: Pick<IncomingMessage, "headers" | "socket">): string {
  const real = trustProxy ? String(req.headers["x-real-ip"] ?? "").trim() : "";
  return real || req.socket.remoteAddress || "unknown";
}

function cors(cfg: Config, req: IncomingMessage, res: ServerResponse) {
  const origin = String(req.headers.origin ?? "");
  const allow = cfg.allowedOrigins.includes("*") ? "*" : cfg.allowedOrigins.includes(origin) ? origin : "";
  if (allow) {
    res.setHeader("access-control-allow-origin", allow);
    res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    res.setHeader("access-control-allow-headers", "content-type");
    res.setHeader("vary", "origin");
  }
}

function send(res: ServerResponse, code: number, body?: unknown) {
  res.statusCode = code;
  res.setHeader("cache-control", "no-store");
  if (body === undefined) return res.end();
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
}
