// The Guardian agent's heartbeat: one blip per check this page has seen it finish. Nothing here is on a timer
// of its own; if the agent stops, the line goes flat.
import { useRef, type RefObject } from "react";
import { venueState } from "@postdated/sdk";
import { useI18n } from "../i18n/index.tsx";
import { LiveLine } from "../ui/AppBar.tsx";
import { useOnScreen, usePulse, type Pulse } from "./useAgent.ts";
import "./agent.css";

const SEGMENTS = 40;
const FLAT = "M0 24H48";
const CHECK = "M0 24H14L18 17L23 34L28 9L32 28L35 24H48";
const MOVE = "M0 24H10L15 12L21 44L28 2L34 36L38 24H48";

export function AgentPulse() {
  const ref = useRef<HTMLDivElement>(null);
  return <PulseView p={usePulse(useOnScreen(ref))} box={ref} />;
}

/** `brief` leaves out the sentence about Blend, for a place that already says it. */
export function PulseView({ p, box, brief }: { p: Pulse; box?: RefObject<HTMLDivElement | null>; brief?: boolean }) {
  const { t } = useI18n();
  const state = p.venueStatus === undefined ? undefined : venueState(p.venueStatus);
  const doing =
    p.state === "off" ? t("agent.pulse.offText") : state === undefined ? t("agent.pulse.connectingText") : state === "active" ? t("agent.pulse.active") : p.parked ? t("agent.pulse.pulling") : t("agent.pulse.safe");
  const flat = Array.from({ length: SEGMENTS - p.beats.length }, (_, i) => i);
  return (
    <div className={`pd-pulse is-${p.state}`} ref={box}>
      <div className="pd-pulse__head">
        <LiveLine live={p.state === "on"} text={t(p.state === "on" ? "agent.pulse.on" : p.state === "off" ? "agent.pulse.off" : "agent.pulse.connecting")} />
        {p.state === "on" && p.secondsAgo !== undefined && <span className="pd-pulse__ago">{p.secondsAgo < 1 ? t("agent.pulse.now") : t("agent.pulse.ago", { n: p.secondsAgo })}</span>}
      </div>
      <div className="pd-pulse__screen" aria-hidden="true">
        {/* A new key per check, so the strip slides one blip to the left each time. */}
        <div className="pd-pulse__strip" key={p.beats.at(-1)?.id ?? 0}>
          {flat.map((i) => (
            <svg key={`f${i}`} viewBox="0 0 48 48">
              <path d={FLAT} pathLength={1} />
            </svg>
          ))}
          {p.beats.map((b) => (
            <svg key={b.id} viewBox="0 0 48 48" className="is-beat">
              <path d={b.moved ? MOVE : CHECK} pathLength={1} />
            </svg>
          ))}
        </div>
      </div>
      {(!brief || p.state === "off") && (
        <p className="pd-pulse__doing" aria-live="polite">
          {doing}
        </p>
      )}
    </div>
  );
}
