// Payment requests waiting for their cheque, above the cheque list. They live in this browser until someone pays them.
import { useState } from "react";
import { Button } from "../ui/Button.tsx";
import { Figure } from "../ui/Figure.tsx";
import { useUiText } from "../ui/text.tsx";
import { useI18n } from "../i18n/index.tsx";
import { requestIn, type Asked } from "../lib/asked.ts";

export function AskedList({ asked, me, names, onRemove }: { asked: Asked[]; me?: string; names: (a: string) => string; onRemove: (a: Asked) => void }) {
  const { t } = useI18n();
  const ui = useUiText();
  const [copied, setCopied] = useState<string | undefined>();
  const copy = (link: string) =>
    navigator.clipboard
      .writeText(link)
      .then(() => {
        setCopied(link);
        setTimeout(() => setCopied(undefined), 1600);
      })
      .catch(() => undefined);
  return (
    <section className="pd-list" aria-label={t("cheques.asked.title")}>
      <header className="pd-list__head">
        <h2 className="pd-list__title">{t("cheques.asked.title")}</h2>
        <span className="pd-list__sub">{t("cheques.asked.kept")}</span>
      </header>
      <ol className="pd-list__rows">
        {asked.map((a) => {
          const r = requestIn(a.link)!;
          return (
            <li key={a.link} className="pd-asked__row">
              <span className="pd-list__who">
                <span className="pd-list__name" title={r.memo || undefined}>{r.memo || t("cheques.asked.noMemo")}</span>
                <span className="pd-list__sub">
                  {t("cheques.asked.due", { n: r.days })}
                  {r.to !== me && ` · ${t("cheques.toFrom", { name: names(r.to) })}`}
                </span>
              </span>
              <span className="pd-list__amount">
                <Figure units={r.units} size="list" tab unit={false} />
              </span>
              <span className="pd-asked__actions">
                <Button kind="quiet" onClick={() => void copy(a.link)}>
                  {copied === a.link ? ui.id.copied : t("cheques.asked.copy")}
                </Button>
                <Button kind="quiet" onClick={() => onRemove(a)}>
                  {t("cheques.asked.remove")}
                </Button>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
