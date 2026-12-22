import { I18nProvider } from "./i18n/index.tsx";
import { TryPage } from "./try/TryPage.tsx";

/** One app. The try page is at / and /try until the landing page arrives. */
export function App() {
  return (
    <I18nProvider>
      <TryPage />
    </I18nProvider>
  );
}
