import { I18nProvider, useI18n } from "./i18n/index.tsx";
import { Landing } from "./landing/Landing.tsx";
import { TryPage } from "./try/TryPage.tsx";
import { PoolPage } from "./pool/PoolPage.tsx";
import { Header, LanguagePicker } from "./ui/Shell.tsx";
import { LANGS } from "./i18n/index.tsx";

/** One app: the landing at /, the guided try page at /try, the pool at /pool, and a not-found page. */
export function App() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  return (
    <I18nProvider>{path === "/" ? <Landing /> : path === "/try" ? <TryPage /> : path === "/pool" ? <PoolPage /> : <NotFound />}</I18nProvider>
  );
}

function NotFound() {
  const { t, lang, setLang } = useI18n();
  return (
    <div className="landing">
      <Header home={t("shell.home")} clock={null} language={<LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />} />
      <main className="landing__main">
        <section className="landing__hero-text" style={{ paddingTop: 96 }}>
          <h1 className="landing__h2">{t("notFound.title")}</h1>
          <p className="landing__text">
            <a href="/">{t("notFound.home")}</a> · <a href="/try">{t("nav.tryIt")}</a>
          </p>
        </section>
      </main>
    </div>
  );
}
