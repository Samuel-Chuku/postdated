import { txUrl } from "@postdated/sdk";
import { net } from "../lib/net.ts";
import { useI18n } from "../i18n/index.tsx";

export function TxLink({ hash, label }: { hash: string; label?: string }) {
  const { t } = useI18n();
  if (!hash) return <span className="tx tx--known">{t("tx.known")}</span>;
  return (
    <a className="tx" href={txUrl(net, hash)} target="_blank" rel="noreferrer" title={t("tx.title", { h: hash.slice(0, 8) })}>
      {label ?? t("tx.short", { h: hash.slice(0, 6) })}
      <svg viewBox="0 0 12 12" aria-hidden="true">
        <path d="M4 2h6v6M10 2 3 9" />
      </svg>
    </a>
  );
}
