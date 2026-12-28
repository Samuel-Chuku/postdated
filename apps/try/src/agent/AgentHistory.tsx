// What the Guardian agent has done in the last 7 days, newest first: seven rows a page, with a filter.
// Every row is one height and every page the same, so paging never moves the page.
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, ShieldCheck } from "lucide-react";
import type { AgentRecord, Drill, VenueMove } from "@postdated/sdk";
import { useI18n } from "../i18n/index.tsx";
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { replayable } from "./useAgent.ts";
import "./agent.css";

const PER_PAGE = 7;
const FILTERS = ["all", "drills", "loans"] as const;
type Filter = (typeof FILTERS)[number];

type Row = { at: number; ledger: number; tx: string; kind: "drill" | "loan" | "return"; text: string; took?: string; drill?: Drill };
const ICON = { drill: ShieldCheck, loan: ArrowUpRight, return: ArrowDownLeft };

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
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const rescues = record?.drills.flatMap((d) => (d.back?.byGuardian ? [d.back.at - d.ice.at] : [])) ?? [];
  const when = new Intl.DateTimeFormat(lang, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC", hourCycle: "h23" });

  const drillRow = (d: Drill): Row => ({
    ...d.ice,
    tx: d.back?.tx ?? d.ice.tx,
    kind: "drill",
    text: d.back ? t(d.back.byGuardian ? "agent.history.drill" : "agent.history.anyone", { amount: fig(d.back.amount) }) : t(d.over ? "agent.history.nothing" : "agent.history.started"),
    took: d.back && t("agent.history.took", { s: d.back.at - d.ice.at }),
    drill: d,
  });
  const moveRow = (m: VenueMove): Row => ({
    at: m.at,
    ledger: m.ledger,
    tx: m.tx,
    kind: m.kind === "park" ? "loan" : "return",
    text: t(m.kind === "park" ? "agent.history.lent" : "agent.history.back", { amount: fig(m.amount) }),
  });
  const drills = record?.drills.map(drillRow) ?? [];
  const loans = record?.moves.map(moveRow) ?? [];
  const lists: Record<Filter, Row[]> = { all: [...drills, ...loans].sort((a, b) => b.ledger - a.ledger), drills, loans };
  const rows = lists[filter];
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PER_PAGE, (at + 1) * PER_PAGE);

  return (
    <section className="pd-ahist" aria-label={t("agent.history.title")}>
      <div className="pd-ahist__head">
        <div>
          <h2 className="pd-ahist__title">{t("agent.history.title")}</h2>
          {rescues.length > 0 && <p className="pd-ahist__line">{t("agent.history.every", { s: Math.max(...rescues) })}</p>}
        </div>
        {record && (
          <div className="pd-ahist__filters" role="radiogroup" aria-label={t("agent.history.filter")}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={f === filter}
                className={f === filter ? "is-on" : ""}
                onClick={() => {
                  setFilter(f);
                  setPage(0);
                }}
              >
                {t(`agent.history.${f}`)} <span>{lists[f].length}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {!record ? (
        <p className="pd-ahist__empty">{t(failed ? "agent.history.failed" : "agent.history.reading")}</p>
      ) : rows.length === 0 ? (
        <p className="pd-ahist__empty">{t("agent.history.empty")}</p>
      ) : (
        <ol className={`pd-ahist__rows${pages > 1 ? " is-paged" : ""}`}>
          {shown.map((r) => {
            const Icon = ICON[r.kind];
            return (
              <li key={r.tx}>
                <span className={`pd-ahist__icon is-${r.kind}`}>
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="pd-ahist__what">
                  <span className="pd-ahist__text" title={r.text}>
                    {r.text}
                  </span>
                  <span className="pd-ahist__sub">{[t(`agent.history.${r.kind}Tag`), when.format(r.at * 1000), r.took].filter(Boolean).join(" · ")}</span>
                </span>
                {r.drill && replayable(r.drill) && (
                  <button type="button" className="pd-ahist__replay" onClick={() => onReplay(r.drill!)}>
                    {t("agent.history.replay")}
                  </button>
                )}
                <Id value={r.tx} kind="tx" copy={false} />
              </li>
            );
          })}
        </ol>
      )}
      {pages > 1 && (
        <nav className="pd-ahist__pager" aria-label={t("agent.history.title")}>
          <span aria-live="polite">{t("agent.history.range", { a: at * PER_PAGE + 1, b: at * PER_PAGE + shown.length, n: rows.length })}</span>
          <Button kind="outline" size="md" disabled={at === 0} onClick={() => setPage(at - 1)}>
            {t("agent.history.prev")}
          </Button>
          <Button kind="outline" size="md" disabled={at === pages - 1} onClick={() => setPage(at + 1)}>
            {t("agent.history.next")}
          </Button>
        </nav>
      )}
    </section>
  );
}
