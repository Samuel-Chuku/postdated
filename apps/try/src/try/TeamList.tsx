// The cheques of a list payment on the try page: who gets what, and when. Before they are written they are a plan;
// after, each row opens the cheque's own page.
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n } from "../i18n/index.tsx";
import type { TeamCheque } from "../lib/session.ts";

type Item = Omit<TeamCheque, "id" | "amount"> & { id?: string; amount: bigint };

export function TeamList({ title, note, cheques, names }: { title: string; note?: string; cheques: readonly Item[]; names: Record<TeamCheque["to"], string> }) {
  const { t } = useI18n();
  const ui = useUiText();
  return (
    <section className="pd-list pd-try__team" aria-label={title}>
      <header className="pd-try__teamhead">
        <h3 className="pd-list__title">{title}</h3>
        {note && <p className="pd-try__small">{note}</p>}
      </header>
      <ol className="pd-list__rows">
        {cheques.map((c, i) => {
          const cells = (
            <>
              <span className="pd-list__no">{c.id ?? i + 1}</span>
              <span className="pd-list__who">
                <span className="pd-list__name">{names[c.to]}</span>
                <span className="pd-list__sub">{c.memo}</span>
              </span>
              <span className="pd-try__teamdue">{t("team.dueIn", { n: c.days })}</span>
              <span className="pd-list__amount pd-tab">{formatUsdc(c.amount, ui.group, ui.decimal)}</span>
            </>
          );
          return (
            <li key={c.id ?? i}>
              {c.id ? (
                <a className="pd-list__row pd-try__teamrow" href={`/cheques/${c.id}`}>
                  {cells}
                </a>
              ) : (
                <div className="pd-list__row pd-try__teamrow is-plan">{cells}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
