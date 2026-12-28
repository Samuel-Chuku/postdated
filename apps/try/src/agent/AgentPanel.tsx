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
import { PulseView } from "./AgentPulse.tsx";
import { Tank } from "./Tank.tsx";
import { useOnScreen, usePulse } from "./useAgent.ts";
import "./agent.css";

const STEP_MS = 1_800;
/** A drill with nothing to lend again counts as finished this long after Blend is active. */
const SETTLE_S = 30;
/** A finished drill stays on the steps until it is reset, or this long. */
const LINGER_S = 600;
/** The demo admin undoes an "ice" change after this long (RESTORE_MS in the services). */
const RESTORE_S = 180;
const STEPS = ["ice", "back", "over", "lent"] as const;
const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Give `replay` a new `play` to run it again. */
export function AgentPanel({ venue, record, replay, onLive, control }: {
  venue?: { status: number; value: bigint; parked: bigint; cash: bigint };
  record?: AgentRecord;
  replay?: { drill: Drill; play: number };
  onLive: () => void;
  control: ReactNode;
}) {
  const { t, lang } = useI18n();
  const card = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(card);
  const pulse = usePulse(seen);
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);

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
  const iceNow = !!venue && venue.status > 1;
  const [cleared, setCleared] = useState<string>();
  const finished = !!newest?.over && (!!newest.lent || since(newest.over) >= SETTLE_S);
  const running = !!newest && !finished;
  const kept = !!newest && finished && !iceNow && newest.ice.tx !== cleared && since(newest.lent ?? newest.over) < LINGER_S;
  const shown = replay?.drill ?? (running || kept ? newest : undefined);
  const done = (key: (typeof STEPS)[number], i: number) => (replay ? i < played && !!replay.drill[key] : !!shown?.[key] || (key === "ice" && iceNow));

  let iced = iceNow;
  let home = !!venue && venue.parked === 0n;
  let cash = venue?.cash;
  let lent = venue?.parked;
  const total = (cash ?? 0n) + (lent ?? 0n);
  let lentLevel = total > 0n ? Number(((lent ?? 0n) * 1000n) / total) / 1000 : 0;
  let cashLevel = total > 0n ? 1 - lentLevel : 0;
  if (replay) {
    const [ice, back, over, again] = STEPS.map(done);
    iced = !!ice && !over;
    home = !!back && !again;
    // A replay follows only the cash the agent moved: the chain events don't say what else the pool held then.
    const moved = (again ? replay.drill.lent : replay.drill.back)?.amount;
    cash = home ? moved : 0n;
    lent = home ? 0n : moved;
    cashLevel = home ? 1 : 0;
    lentLevel = home ? 0 : 1;
  }
  // The headline sum: everything the pool owns, cheques included; in a replay, only what the agent moved.
  const inCheques = venue ? venue.value - venue.cash - venue.parked : 0n;
  const sum = replay ? replay.drill.back?.amount : venue?.value;
  const status = replay ? (iced ? "ice" : "active") : venue ? venueState(venue.status) : undefined;
  const pct = Math.round(lentLevel * 100);
  const now = !status
    ? t("venue.reading")
    : iced
      ? t(home ? "agent.panel.nowSafe" : "agent.panel.nowComing")
      : home
        ? t("agent.panel.nowNone")
        : replay
          ? t("agent.panel.nowLent")
          : t("agent.panel.nowShare", { pct });
  const when = (at: number) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hourCycle: "h23" }).format(at * 1000);
  const clock = (at: number) => new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC", hourCycle: "h23" }).format(at * 1000);

  return (
    <div className={`pd-agent pd-field${seen ? "" : " is-away"}`} ref={card}>
      <header className="pd-agent__head">
        <div className="pd-agent__what">
          <h2 className="pd-agent__title">{t("names.guardian")}</h2>
          <p>{t("agent.panel.text")}</p>
        </div>
        <div className="pd-agent__control">
          {iceNow && pulse.restoreIn !== undefined && <Countdown left={pulse.restoreIn} />}
          {control}
        </div>
      </header>

      <PulseView p={pulse} brief />

      <div className="pd-agent__money">
        <div className="pd-agent__total">
          <p>{t(replay ? "agent.panel.moved" : "agent.panel.total")}</p>
          <p className="pd-agent__sum">{sum === undefined ? "…" : <>{fig(sum)} <small>USDC</small></>}</p>
          <p>{replay ? t("agent.panel.movedNote") : inCheques > 0n ? t("agent.panel.totalNote", { amount: fig(inCheques) }) : t("agent.panel.totalCash")}</p>
        </div>
        <h3 className={`pd-agent__now${iced ? " is-iced" : ""}`} aria-live="polite">
          {now}
        </h3>
        <div className="pd-agent__stage">
          <Tank icon={<PiggyBank size={18} strokeWidth={1.75} aria-hidden="true" />} label={t(replay ? "agent.panel.cashBack" : "agent.panel.cash")} units={cash} level={cashLevel} tone="cash" />
          {/* A new key each time the money changes side, so the drops run once in that direction. */}
          <div className={`pd-agent__track${home ? " is-home" : ""}`} key={home ? "home" : "out"} aria-hidden="true">
            <i />
            <i />
            <i />
            <ShieldCheck className="pd-agent__shield" size={20} strokeWidth={1.75} />
          </div>
          <Tank
            icon={<Landmark size={18} strokeWidth={1.75} aria-hidden="true" />}
            label={t(net.venueKind === "mock" ? "venue.mock" : "agent.panel.onBlend")}
            units={lent}
            level={lentLevel}
            tone="lent"
            iced={iced}
            status={status ? t(`venue.${status}` as Key) : undefined}
          />
        </div>
      </div>

      <div className="pd-agent__drill">
        <div className="pd-agent__drillhead">
          <h3>{replay ? t("agent.panel.replaying", { when: when(replay.drill.ice.at) }) : t(kept ? "agent.panel.finished" : running || iceNow ? "agent.panel.running" : "agent.panel.explain")}</h3>
          {!replay && kept && (
            <Button kind="fieldline" size="md" onClick={() => setCleared(newest.ice.tx)}>
              {t("agent.panel.reset")}
            </Button>
          )}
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

/** How long until Blend is made active again without anyone pressing the button. */
function Countdown({ left }: { left: number }) {
  const { t } = useI18n();
  const share = Math.min(1, left / RESTORE_S);
  return (
    <div className="pd-agent__timer" role="timer">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="17" />
        <circle cx="20" cy="20" r="17" pathLength={1} style={{ strokeDashoffset: 1 - share }} />
      </svg>
      <span>
        {t(left > 0 ? "agent.panel.restoresIn" : "agent.panel.restoring")}
        {left > 0 && <b>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</b>}
      </span>
    </div>
  );
}
