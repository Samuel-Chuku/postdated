// The Guardian agent at a glance (/pool): what it does, its heartbeat, where the lent cash is now, and the four
// steps of a drill. One stage shows both the live state and a replay, so nothing is drawn twice.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Landmark, PiggyBank, ShieldCheck } from "lucide-react";
import { venueState, type AgentRecord, type Drill, type Moment } from "@postdated/sdk";
import { useI18n, type Key } from "../i18n/index.tsx";
import { net } from "../lib/net.ts";
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { AgentPulse } from "./AgentPulse.tsx";
import "./agent.css";

const STEP_MS = 1_800;
/** A finished drill stays on the steps this long. */
const LINGER_S = 30;
const STEPS = ["ice", "back", "over", "lent"] as const;
const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Give `replay` a new `play` to run it again. */
export function AgentPanel({ venue, record, replay, onLive, control }: {
  venue?: { status: number; parked: bigint };
  record?: AgentRecord;
  replay?: { drill: Drill; play: number };
  onLive: () => void;
  control: ReactNode;
}) {
  const { t, lang } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const card = useRef<HTMLDivElement>(null);

  // ---- the replay's own clock ----
  const [played, setPlayed] = useState(0);
  const play = replay?.play;
  useEffect(() => {
    if (play === undefined) return;
    setPlayed(reduce() ? STEPS.length : 0);
    card.current?.scrollIntoView({ block: "nearest", behavior: reduce() ? "auto" : "smooth" });
  }, [play]);
  useEffect(() => {
    if (play === undefined || played >= STEPS.length) return;
    const timer = setTimeout(() => setPlayed((n) => n + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [play, played]);

  // ---- what the stage shows: the replay, or now ----
  const newest = record?.drills[0];
  const since = (m?: Moment) => (m ? Date.now() / 1000 - m.at : Infinity);
  const running = !!newest && (!newest.over || since(newest.lent ?? newest.over) < LINGER_S);
  const iceNow = !!venue && venue.status > 1;
  const shown = replay?.drill ?? (running ? newest : undefined);
  const done = (key: (typeof STEPS)[number], i: number) => (replay ? i < played && !!replay.drill[key] : !!shown?.[key] || (key === "ice" && iceNow));

  let iced = iceNow;
  let home = !!venue && venue.parked === 0n;
  let amount = home ? newest?.back?.amount : venue?.parked;
  if (replay) {
    const [ice, back, over, lent] = STEPS.map(done);
    iced = !!ice && !over;
    home = !!back && !lent;
    amount = lent ? replay.drill.lent?.amount : replay.drill.back?.amount;
  }
  const status = replay ? (iced ? "ice" : "active") : venue ? venueState(venue.status) : undefined;
  const when = (at: number) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hourCycle: "h23" }).format(at * 1000);
  const clock = (at: number) => new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC", hourCycle: "h23" }).format(at * 1000);

  return (
    <div className="pd-agent pd-field" ref={card}>
      <header className="pd-agent__head">
        <div className="pd-agent__what">
          <h2 className="pd-agent__title">{t("names.guardian")}</h2>
          <p>{t("agent.panel.text")}</p>
        </div>
        {control}
      </header>

      <AgentPulse />

      <div className="pd-agent__stage">
        <div className={`pd-agent__node${home ? " is-on" : ""}`}>
          <PiggyBank size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t("agent.replay.pool")}</span>
        </div>
        <div className="pd-agent__track">
          <ShieldCheck className="pd-agent__shield" size={20} strokeWidth={1.75} aria-hidden="true" />
          {amount !== undefined && <span className={`pd-agent__cash${home ? " is-home" : ""}`}>{fig(amount)} USDC</span>}
        </div>
        <div className={`pd-agent__node${home ? "" : " is-on"}${iced ? " is-iced" : ""}`}>
          <Landmark size={20} strokeWidth={1.75} aria-hidden="true" />
          <span>{t(net.venueKind === "mock" ? "venue.mock" : "agent.replay.blend")}</span>
          <span className="pd-agent__status" aria-live="polite">
            {status ? t(`venue.${status}` as Key) : "…"}
          </span>
        </div>
      </div>

      <div className="pd-agent__drill">
        <div className="pd-agent__drillhead">
          <h3>{replay ? t("agent.panel.replaying", { when: when(replay.drill.ice.at) }) : t(running || iceNow ? "agent.panel.running" : "agent.panel.explain")}</h3>
          {replay && (
            <button type="button" className="pd-agent__live" onClick={onLive}>
              {t("agent.panel.live")}
            </button>
          )}
        </div>
        <ol className="pd-agent__steps">
          {STEPS.map((key, i) => {
            const on = done(key, i);
            const m = shown?.[key];
            return (
              <li key={key} className={on ? "is-done" : ""}>
                <span className="pd-agent__label">
                  <span className="pd-agent__n">{i + 1}</span>
                  {t(`agent.panel.${key}`)}
                </span>
                <span className="pd-agent__proof">
                  {on && m && (
                    <>
                      {clock(m.at)} <Id value={m.tx} kind="tx" copy={false} />
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {net.venueKind === "blend" && (
        <p className="pd-agent__foot">
          {t("venue.blend")} <Id value={net.contracts.venue} kind="contract" copy={false} />
        </p>
      )}
    </div>
  );
}
