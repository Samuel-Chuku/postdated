// The services API (guardian and demo admin). Optional: every figure on screen is read from the chain;
// the services only let a visitor put the testnet Blend pool on ice and back.
export const SERVICES_URL: string = import.meta.env.VITE_SERVICES_URL || (import.meta.env.DEV ? "http://localhost:8787" : "");

export type VenueChange =
  | { ok: true; status: number; tx?: string; restoreAt?: number }
  | { ok: false; retryAfter: number }
  | { ok: false; offline: true };

/** Ask the demo admin to put the venue on ice or make it active. Never throws. */
export async function changeVenue(status: "ice" | "active"): Promise<VenueChange> {
  if (!SERVICES_URL) return { ok: false, offline: true };
  try {
    const r = await fetch(`${SERVICES_URL}/api/demo/venue-status`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
      signal: AbortSignal.timeout(45_000),
    });
    const body = (await r.json().catch(() => ({}))) as { status?: number; tx?: string; restoreAt?: number; retryAfter?: number };
    if (r.status === 429) return { ok: false, retryAfter: body.retryAfter ?? 30 };
    if (!r.ok) return { ok: false, offline: true };
    return { ok: true, status: body.status ?? (status === "ice" ? 2 : 0), tx: body.tx, restoreAt: body.restoreAt };
  } catch {
    return { ok: false, offline: true };
  }
}

/** When an "ice" status will be undone by the demo admin, if it said. Never throws. */
export async function restoreAt(): Promise<number | undefined> {
  if (!SERVICES_URL) return undefined;
  try {
    const r = await fetch(`${SERVICES_URL}/api/guardian`, { signal: AbortSignal.timeout(5_000) });
    return r.ok ? ((await r.json()) as { restoreAt?: number }).restoreAt : undefined;
  } catch {
    return undefined;
  }
}

export interface AgentView {
  /** Unix ms by the server's clock: when the Guardian agent last finished a check. */
  lastLoopAt?: number;
  status?: number;
  parked?: string;
  /** Unix ms by the server's clock: when the demo admin makes Blend active again. */
  restoreAt?: number;
}

/** The Guardian agent's latest check. Never throws. */
export async function agentView(): Promise<AgentView | undefined> {
  if (!SERVICES_URL) return undefined;
  try {
    const r = await fetch(`${SERVICES_URL}/api/guardian`, { signal: AbortSignal.timeout(5_000) });
    return r.ok ? ((await r.json()) as AgentView) : undefined;
  } catch {
    return undefined;
  }
}
