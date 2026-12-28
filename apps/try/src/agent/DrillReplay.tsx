// A replay of one real drill: the cash crosses from Blend to the pool and back while the drill's own
// transactions tick off under it. It plays once when it comes into view, then on request.
import { useEffect, useRef, useState } from "react";
import type { Drill } from "@postdated/sdk";
import { useI18n } from "../i18n/index.tsx";
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useOnScreen } from "./useAgent.ts";
import "./agent.css";

const STEP_MS = 1_800;
const reduce = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Give it a new `key` to show another drill. */
export function DrillReplay({ drill }: { drill: Drill }) {
  const { t, lang } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useOnScreen(ref);
  const steps = [
    { key: "ice", at: drill.ice, text: t("agent.replay.ice") },
    ...(drill.back ? [{ key: "back", at: drill.back, text: t("agent.replay.back", { amount: fig(drill.back.amount) }) }] : []),
    ...(drill.over ? [{ key: "over", at: drill.over, text: t("agent.replay.over") }] : []),
    ...(drill.lent ? [{ key: "lent", at: drill.lent, text: t("agent.replay.lent", { amount: fig(drill.lent.amount) }) }] : []),
  ];
  // How many steps have happened; 0 is the moment before the drill.
  const [done, setDone] = useState(() => (reduce() ? steps.length : 0));
  useEffect(() => {
    if (!seen || done >= steps.length) return;
    const timer = setTimeout(() => setDone((n) => n + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [seen, done, steps.length]);

  const has = (key: string) => steps.slice(0, done).some((s) => s.key === key);
  const iced = has("ice") && !has("over");
  const home = has("back") && !has("lent");
  const amount = has("lent") ? drill.lent!.amount : (drill.back?.amount ?? 0n);
  const clock = new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "UTC", hourCycle: "h23" });
  const day = new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", timeZone: "UTC" }).format(drill.ice.at * 1000);
  return (
    <div className="pd-replay" ref={ref}>
      <div className="pd-replay__head">
        <h3 className="pd-replay__title">{t("agent.replay.title", { day })}</h3>
        <Button kind="quiet" size="md" onClick={() => setDone(0)}>
          {t("agent.replay.again")}
        </Button>
      </div>
      <div className="pd-replay__stage" aria-hidden="true">
        <div className={`pd-replay__node${home ? " is-on" : ""}`}>{t("agent.replay.pool")}</div>
        <div className={`pd-replay__node is-right${home ? "" : " is-on"}${iced ? " is-iced" : ""}`}>
          {t("agent.replay.blend")} <span className="pd-replay__status">{t(iced ? "venue.ice" : "venue.active")}</span>
        </div>
        <div className="pd-replay__track">
          <span className={`pd-replay__cash${home ? " is-home" : ""}`}>{fig(amount)}</span>
        </div>
      </div>
      <ol className="pd-replay__steps">
        {steps.map((s, i) => (
          <li key={s.key} className={i < done ? "is-done" : ""}>
            <span className="pd-replay__time">{clock.format(s.at.at * 1000)}</span>
            <span className="pd-replay__text">{s.text}</span>
            <Id value={s.at.tx} kind="tx" copy={false} />
          </li>
        ))}
      </ol>
      <p className="pd-replay__note">{t("agent.replay.note")}</p>
    </div>
  );
}
