// The app's menu, the same on every page: the guided story first, then the pages you use as yourself.
import { useI18n } from "../i18n/index.tsx";
import "../ui/appbar.css";

export type AppPage = "try" | "cheques" | "pool" | "write" | "proofs";
const PAGES: AppPage[] = ["try", "cheques", "pool", "write", "proofs"];

export function PageNav({ page }: { page: AppPage }) {
  const { t } = useI18n();
  return (
    <nav className="pd-appnav" aria-label={t("app.nav.label")}>
      {PAGES.map((p) => (
        <a key={p} href={`/${p}`} className={`pd-appnav__link${p === page ? " is-on" : ""}`} aria-current={p === page ? "page" : undefined}>
          {p === "try" ? t("nav.tryIt") : t(`app.nav.${p}`)}
        </a>
      ))}
    </nav>
  );
}
