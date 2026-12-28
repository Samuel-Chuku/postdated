// What the Guardian agent has done in the last 7 days, newest first: each drill as one row, and its ordinary moves.
import { useState } from "react";
import type { AgentRecord, Drill, VenueMove } from "@postdated/sdk";
import { useI18n, type Key } from "../i18n/index.tsx";
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { replayable } from "./useAgent.ts";
import "./agent.css";

const SHOWN = 6;

type Row = { at: number; ledger: number; tx: string; text: string; drill?: Drill };

/** "10 drills in the last 7 days…", or undefined when none had money in it. */
export function useRecordLine(record?: AgentRecord): string | undefined {
  const { t } = useI18n();
  const real = record?.drills.filter((d) => d.back?.byGuardian) ?? [];
  if (real.length === 0) return undefined;
  const slowest = Math.max(...real.map((d) => d.back!.at - d.ice.at));
  return t(real.length === 1 ? "agent.history.lineOne" : "agent.history.line", { n: real.length, s: slowest });
}

export function AgentHistory({ record, failed, onReplay }: { record?: AgentRecord; failed: boolean; onReplay: (d: Drill) => void }) {
  const { t, lang } = useI18n();
  const ui = useUiText();
  const fig = (u: bigint) => formatUsdc(u, ui.group, ui.decimal);
  const [all, setAll] = useState(false);
  const line = useRecordLine(record);
  const when = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hourCycle: "h23" });

  const drillText = (d: Drill) => {
    if (!d.back) return t(d.over ? "agent.history.nothing" : "agent.history.started");
    const key: Key = d.back.byGuardian ? "agent.history.drill" : "agent.history.anyone";
    return t(key, { amount: fig(d.back.amount), s: d.back.at - d.ice.at });
  };
  const moveText = (m: VenueMove) => t(m.kind === "park" ? "agent.history.lent" : "agent.history.back", { amount: fig(m.amount) });
  const rows: Row[] = record
    ? [
        ...record.drills.map((d) => ({ at: d.ice.at, ledger: d.ice.ledger, tx: d.back?.tx ?? d.ice.tx, text: drillText(d), drill: d })),
        ...record.moves.map((m) => ({ at: m.at, ledger: m.ledger, tx: m.tx, text: moveText(m) })),
      ].sort((a, b) => b.ledger - a.ledger)
    : [];
  return (
    <div className="pd-ahist">
      <h3 className="pd-ahist__title">{t("agent.history.title")}</h3>
      {line && <p className="pd-ahist__line">{line}</p>}
      {!record ? (
        <p className="pd-ahist__empty">{t(failed ? "agent.history.failed" : "agent.history.reading")}</p>
      ) : rows.length === 0 ? (
        <p className="pd-ahist__empty">{t("agent.history.empty")}</p>
      ) : (
        <ol className="pd-ahist__rows">
          {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
            <li key={r.tx} className={r.drill ? "is-drill" : ""}>
              <span className="pd-ahist__when">{when.format(r.at * 1000)}</span>
              <span className="pd-ahist__text">
                {r.drill && <strong>{t("agent.history.tag")}</strong>} {r.text}
              </span>
              <span className="pd-ahist__acts">
                {r.drill && replayable(r.drill) && (
                  <button type="button" className="pd-ahist__replay" onClick={() => onReplay(r.drill!)}>
                    {t("agent.history.replay")}
                  </button>
                )}
                <Id value={r.tx} kind="tx" copy={false} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {!all && rows.length > SHOWN && (
        <Button kind="quiet" size="md" onClick={() => setAll(true)}>
          {t("story.showAll", { n: rows.length })}
        </Button>
      )}
    </div>
  );
}
