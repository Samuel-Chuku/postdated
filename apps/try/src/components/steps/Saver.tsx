import type { StepState } from "../../App.tsx";
import { useI18n } from "../../i18n/index.tsx";
import type { Withdrawal } from "../../lib/session.ts";
import { TxLink } from "../TxLink.tsx";
import { Arrow } from "./Accounts.tsx";

export interface Position {
  shares: bigint;
  value: bigint;
  totalShares: bigint;
}

/** The saver's slice of the pool, as a percentage with one decimal. */
export function slicePct(shares: bigint, total: bigint): number {
  return total > 0n ? Number((shares * 1000n) / total) / 10 : 0;
}

/** Step 6: the saver withdraws everything, and sees what they put in against what they took out. */
export function SaverStep(p: {
  /** USDC units the saver put into the pool at Cash now; undefined if it never did. */
  deposited?: bigint;
  position?: Position;
  positionFailed: boolean;
  state: StepState;
  result?: Withdrawal;
  onWithdraw: () => void;
}) {
  const { t, lang, money: exact } = useI18n();
  const money = (units: bigint) => exact(units, 2, 2);
  const pct = (n: number) => n.toLocaleString(lang, { maximumFractionDigits: 1 });
  const signed = (units: bigint) => `${units >= 0n ? "+" : "−"}${money(units >= 0n ? units : -units)}`;
  const running = p.state.state === "running";

  if (p.result) {
    const r = p.result;
    const out = r.amount !== undefined ? BigInt(r.amount) : undefined;
    const put = r.deposited !== undefined ? BigInt(r.deposited) : undefined;
    return (
      <>
        <div className="paid paid--saver" role="status">
          <span className="paid__label">{t("saver.paid")}</span>
          <span className="paid__amount">
            <span className="mono" title={out !== undefined ? exact(out) : undefined}>
              {out !== undefined ? money(out) : "—"}
            </span>{" "}
            <span className="paid__ccy">USDC</span>
          </span>
          {out !== undefined && put !== undefined && <span className="paid__gain mono">{signed(out - put)} USDC</span>}
        </div>
        <ul className="facts">
          {out !== undefined && put !== undefined && <li>{t("saver.back", { in: money(put), out: money(out) })}</li>}
          {r.pct !== undefined && <li>{t("saver.why", { pct: pct(r.pct) })}</li>}
        </ul>
        <ol className="checklist">
          <li className="check check--done">
            <span className="check__mark" aria-hidden="true" />
            <span className="check__text">{r.hash ? t("saver.step") : t("saver.already")}</span>
            {r.hash && <TxLink hash={r.hash} />}
          </li>
        </ol>
      </>
    );
  }

  if (p.deposited === undefined) {
    return <p className="panel__lede">{t("saver.none")}</p>;
  }

  const pos = p.position;
  const gain = pos ? pos.value - p.deposited : undefined;
  return (
    <>
      <p className="panel__lede">{t("saver.lede")}</p>

      <div className={`stake${pos ? "" : " is-loading"}`} aria-live="polite">
        <div className="stake__row">
          <span className="stake__label">{t("saver.putIn")}</span>
          <span className="stake__num mono">{money(p.deposited)}</span>
        </div>
        <div className="stake__row">
          <span className="stake__label">{t("saver.worth")}</span>
          <span className="stake__num mono">{pos ? money(pos.value) : "—"}</span>
        </div>
        <div className="stake__row stake__row--total">
          <span className="stake__label">{t("saver.gain")}</span>
          <span className={`stake__num mono${gain !== undefined && gain < 0n ? " is-down" : ""}`}>{gain !== undefined ? signed(gain) : "—"}</span>
        </div>
        <p className="quote__live">
          <span className="live-dot" aria-hidden="true" />
          {pos ? `${t("saver.slice", { pct: pct(slicePct(pos.shares, pos.totalShares)) })} · ${t("saver.live")}` : t("saver.reading")}
        </p>
      </div>
      {p.positionFailed && !pos && <p className="note note--warn">{t("stats.rpc")}</p>}

      {p.state.state === "failed" && (
        <p className="note note--error" role="alert">
          {p.state.error}
        </p>
      )}

      <div className="panel__actions">
        <button type="button" className="btn btn--primary btn--lg" onClick={p.onWithdraw} disabled={running}>
          {running && <span className="spinner" aria-hidden="true" />}
          {running
            ? t("saver.running")
            : p.state.state === "failed"
              ? t("saver.retry")
              : pos
                ? t("saver.cta", { amount: money(pos.value) })
                : t("saver.ctaPlain")}
          {!running && <Arrow />}
        </button>
        <span className="panel__hint">{t("saver.hint")}</span>
      </div>
    </>
  );
}
