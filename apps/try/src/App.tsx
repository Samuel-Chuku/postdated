import { I18nProvider, useI18n } from "./i18n/index.tsx";
import { Landing } from "./landing/Landing.tsx";
import { TryPage } from "./try/TryPage.tsx";
import { PoolPage } from "./pool/PoolPage.tsx";
import { ChequesPage } from "./cheques/ChequesPage.tsx";
import { ProofsPage } from "./proofs/ProofsPage.tsx";
import { WritePage } from "./write/WritePage.tsx";
import { Header, LanguagePicker } from "./ui/Shell.tsx";
import { LANGS } from "./i18n/index.tsx";

/** One app: the landing at /, the try page at /try, the cheques at /cheques[/:id], the pool at /pool, proofs at /proofs, writing at /write, and a not-found page. */
export function App() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  return (
    <I18nProvider>{path === "/" ? <Landing /> : path === "/try" ? <TryPage /> : path === "/pool" ? <PoolPage /> : path === "/cheques" || /^\/cheques\/\d+$/.test(path) ? <ChequesPage /> : path === "/proofs" ? <ProofsPage /> : path === "/write" ? <WritePage /> : <NotFound />}</I18nProvider>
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
