// The side panel's record of money moving: locked, paid, returned, each with its transaction.
import { Check, Lock, Undo2 } from "lucide-react";
import { Status } from "@postdated/sdk";
import { Figure } from "../ui/Figure.tsx";
import { Id } from "../ui/Id.tsx";
import { useI18n } from "../i18n/index.tsx";
import type { Row } from "./useCheques.ts";

export interface Payment {
  key: string;
  id: string;
  kind: "locked" | "early" | "date" | "returned";
  /** Who locked it, or who received it. */
  who: string;
  units: bigint;
  tx?: string;
}

/** One cheque's payments, newest first, as everywhere in the app. */
export function paymentsOf(r: Row): Payment[] {
  const id = r.cheque.id.toString();
  const face = BigInt(r.cheque.amount);
  const out: Payment[] = [{ key: `${id}-locked`, id, kind: "locked", who: r.cheque.payer, units: face, tx: r.writeTx }];
  if (r.soldFor !== undefined) out.push({ key: `${id}-early`, id, kind: "early", who: r.payee, units: r.soldFor, tx: r.cashTx });
  if (r.cheque.status === Status.Settled) out.push({ key: `${id}-date`, id, kind: "date", who: r.cheque.holder, units: face, tx: r.closeTx });
  if (r.cheque.status === Status.Released) out.push({ key: `${id}-returned`, id, kind: "returned", who: r.cheque.payer, units: face, tx: r.closeTx });
  return out.reverse();
}

const MARKS = {
  locked: <Lock size={14} strokeWidth={2} aria-hidden="true" />,
  early: <Check size={14} strokeWidth={2.5} aria-hidden="true" />,
  date: <Check size={14} strokeWidth={2.5} aria-hidden="true" />,
  returned: <Undo2 size={14} strokeWidth={2} aria-hidden="true" />,
};

export function Payments({ list, names, numbered }: { list: Payment[]; names: (a: string) => string; /** Say which cheque each belongs to. */ numbered?: boolean }) {
  const { t } = useI18n();
  return (
    <section className="pd-pay" aria-labelledby="pd-pay-title">
      <h3 className="pd-pay__title" id="pd-pay-title">{t("cheques.payments.title")}</h3>
      {list.length === 0 ? (
        <p className="pd-chq__note">{t("cheques.payments.none")}</p>
      ) : (
        <ol className="pd-pay__list">
          {list.map((p) => (
            <li key={p.key} className={`pd-pay__row pd-pay__row--${p.kind}`}>
              <span className="pd-pay__mark">{MARKS[p.kind]}</span>
              <span className="pd-pay__what">
                <span className="pd-pay__name">{t(p.kind === "locked" ? "cheques.payments.lockedBy" : p.kind === "returned" ? "cheques.payments.returnedTo" : "cheques.payments.paidTo", { name: names(p.who) })}</span>
                <span className="pd-pay__sub">
                  {numbered ? <a href={`/cheques/${p.id}`}>{t("cheques.drawer.title", { id: p.id })}</a> : <span>{t(`cheques.payments.when.${p.kind}`)}</span>}
                  {p.tx && <Id value={p.tx} kind="tx" copy={false} />}
                </span>
              </span>
              <Figure units={p.units} size="body" tab unit={false} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
