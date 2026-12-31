// The cheques of a list payment before they are written: who gets what, and when. Once written, ChequeBoard shows them.
import { formatUsdc } from "../ui/money.ts";
import { useUiText } from "../ui/text.tsx";
import { useI18n } from "../i18n/index.tsx";
import type { TeamCheque } from "../lib/session.ts";

type Item = Pick<TeamCheque, "to" | "days" | "memo"> & { amount: bigint };

export function TeamList({ title, cheques, names }: { title: string; cheques: readonly Item[]; names: Record<TeamCheque["to"], string> }) {
  const { t } = useI18n();
  const ui = useUiText();
  return (
    <section className="pd-list pd-try__team" aria-label={title}>
      <header className="pd-try__teamhead">
        <h3 className="pd-list__title">{title}</h3>
      </header>
      <ol className="pd-list__rows">
        {cheques.map((c, i) => (
          <li key={i} className="pd-list__row pd-try__teamrow is-plan">
            <span className="pd-list__no">{i + 1}</span>
            <span className="pd-list__who">
              <span className="pd-list__name">{names[c.to]}</span>
              <span className="pd-list__sub">{c.memo}</span>
            </span>
            <span className="pd-try__teamdue">{t("team.dueIn", { n: c.days })}</span>
            <span className="pd-list__amount pd-tab">{formatUsdc(c.amount, ui.group, ui.decimal)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
