// The Guardian agent, live: its heartbeat from the services API, and its record from chain events.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { agentRecord, type AgentEvent, type AgentRecord, type Drill } from "@postdated/sdk";
import recorded from "../content/drill.json";
import { pd } from "../lib/net.ts";
import { agentView } from "../lib/services.ts";

const POLL_MS = 2_000;
/** No new check for this long: the agent isn't reporting. Its slowest pass is allowed 20 s. */
const SILENT_MS = 25_000;
const RECORD_MS = 10_000;
const LEDGER_MS = 5_000;

/** True while the element is on screen and the tab is in front, so nothing polls unseen. */
export function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  const [front, setFront] = useState(() => !document.hidden);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver((es) => setSeen(es[es.length - 1]!.isIntersecting));
    io.observe(ref.current);
    const onVisible = () => setFront(!document.hidden);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ref]);
  return seen && front;
}

export interface Beat {
  id: number;
  /** The pool's lent amount changed since the check before. */
  moved: boolean;
}

export interface Pulse {
  /** "on" once the page has seen the agent complete a new check. */
  state: "connecting" | "on" | "off";
  /** The checks this page has seen, oldest first. */
  beats: Beat[];
  /** Seconds since the last one, by this device's clock only: it may differ from the server's. */
  secondsAgo?: number;
  venueStatus?: number;
  parked?: bigint;
  /** Seconds until the demo admin makes Blend active again by itself. */
  restoreIn?: number;
}

const KEEP_BEATS = 40;

export function usePulse(on: boolean): Pulse {
  const [p, setP] = useState<Omit<Pulse, "secondsAgo" | "restoreIn"> & { seenAt?: number; restoreAt?: number }>({ state: "connecting", beats: [] });
  const last = useRef<{ loop?: number; parked?: string; changedAt: number; restore?: { server: number; here: number } }>({ changedAt: 0 });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    last.current.changedAt = Date.now();
    const read = async () => {
      const v = await agentView();
      if (!live) return;
      const l = last.current;
      if (v?.lastLoopAt !== undefined && v.lastLoopAt !== l.loop) {
        const first = l.loop === undefined;
        const beat = { id: v.lastLoopAt, moved: !first && v.parked !== l.parked };
        // Measured from the server's own last check, so a wrong clock on this device doesn't matter. That check is
        // up to a few seconds old, which only ever adds time: the lowest estimate is the closest.
        const here = v.restoreAt === undefined ? undefined : Date.now() + v.restoreAt - v.lastLoopAt;
        const restore = v.restoreAt === undefined || here === undefined ? undefined : { server: v.restoreAt, here: l.restore?.server === v.restoreAt ? Math.min(l.restore.here, here) : here };
        last.current = { loop: v.lastLoopAt, parked: v.parked, changedAt: Date.now(), restore };
        // The first answer only says when it last checked; the second one shows it's running.
        setP((x) => ({
          state: first ? x.state : "on",
          beats: first ? x.beats : [...x.beats, beat].slice(-KEEP_BEATS),
          seenAt: first ? x.seenAt : Date.now(),
          venueStatus: v.status,
          parked: v.parked === undefined ? undefined : BigInt(v.parked),
          restoreAt: restore?.here,
        }));
      } else if (Date.now() - l.changedAt > SILENT_MS) setP((x) => ({ ...x, state: "off" }));
      timer = setTimeout(read, POLL_MS);
    };
    void read();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [on]);
  return {
    ...p,
    secondsAgo: p.seenAt === undefined ? undefined : Math.max(0, Math.round((now - p.seenAt) / 1000)),
    restoreIn: p.restoreAt === undefined || p.state === "off" ? undefined : Math.max(0, Math.ceil((p.restoreAt - now) / 1000)),
  };
}

// One copy for the tab: the first read takes about 4 s, later ones only fetch what's new.
const events = new Map<string, AgentEvent>();
let readAt: number | undefined;

async function readEvents() {
  const started = Date.now();
  const sinceLedgers = readAt === undefined ? undefined : Math.ceil((started - readAt) / LEDGER_MS) + 40;
  for (const e of await pd.agentEvents({ sinceLedgers })) events.set(`${e.kind}:${e.tx}`, e);
  readAt = started;
}

export function useAgentRecord(on: boolean): { record?: AgentRecord; failed: boolean } {
  const [version, setVersion] = useState(events.size);
  const [ready, setReady] = useState(readAt !== undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      try {
        await readEvents();
        if (!live) return;
        setVersion(events.size);
        setReady(true);
        setFailed(false);
      } catch {
        if (live) setFailed(true);
      }
      if (live) timer = setTimeout(read, RECORD_MS);
    };
    void read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [on]);
  const record = useMemo(() => (ready ? agentRecord([...events.values()]) : undefined), [ready, version]);
  return { record, failed };
}

/** A finished drill with money in it: the only kind worth replaying. */
export const replayable = (d: Drill) => !!d.back?.byGuardian && !!d.over;

/** The recorded drill, for when the chain has none to show. */
export const RECORDED: Drill = {
  ice: recorded.ice,
  back: { ...recorded.back, amount: BigInt(recorded.back.amount), byGuardian: true },
  over: recorded.over,
  lent: { ...recorded.lent, amount: BigInt(recorded.lent.amount) },
};
