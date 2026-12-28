// The S1 frame every app page shares: the app bar with the page nav, a main column, and the drawer.
import type { ReactNode } from "react";
import { AppBar, type AppRole } from "../ui/AppBar.tsx";
import { Drawer } from "../ui/Drawer.tsx";
import { LanguagePicker } from "../ui/Shell.tsx";
import { LANGS, useI18n } from "../i18n/index.tsx";
import { connectWallet, useWallet } from "../lib/wallet.ts";
import { Button } from "../ui/Button.tsx";
import { WalletStrip } from "./WalletStrip.tsx";
import "./app.css";

export type AppPage = "cheques" | "pool" | "write" | "proofs";

export function AppFrame({ page, role, onRole, drawer, drawerOpen = true, onDrawerClose, drawerLabel, inline, wide, children }: {
  page: AppPage;
  /** The role switch, on pages that read differently by role. */
  role?: AppRole;
  onRole?: (r: AppRole) => void;
  drawer?: ReactNode;
  /** On a phone the drawer is a sheet that opens on demand, unless it is `inline`. */
  drawerOpen?: boolean;
  onDrawerClose?: () => void;
  drawerLabel?: string;
  /** On a phone, show the drawer in the page flow under the main column. */
  inline?: boolean;
  /** No drawer: the main column takes the width (up to 1120 px). */
  wide?: boolean;
  children: ReactNode;
}) {
  const { t, lang, setLang } = useI18n();
  const { state } = useWallet();
  const pages: AppPage[] = ["cheques", "pool", "write", "proofs"];
  return (
    <div className="pd-app">
      <AppBar
        home={t("shell.home")}
        env={t("app.env")}
        run={t("app.run")}
        nav={pages.map((p) => ({ href: `/${p}`, label: t(`app.nav.${p}`), current: p === page }))}
        navLabel={t("app.nav.label")}
        role={role}
        roles={role && onRole ? (["payer", "holder", "saver", "guardian"] as AppRole[]).map((id) => ({ id, label: t(`app.roles.${id}`) })) : undefined}
        roleLabel={t("app.viewAs")}
        onRole={onRole}
        wallet={
          state.at !== "on" && (
            <Button kind="fieldline" size="md" busy={state.at === "connecting"} busyLabel={t("wallet.connecting")} onClick={() => void connectWallet()}>
              {t("wallet.connect")}
            </Button>
          )
        }
        language={<LanguagePicker label={t("shell.language")} value={lang} options={LANGS} onChange={setLang} />}
      />
      <div className={`pd-app__layout${drawer ? "" : " is-wide"}${inline ? " is-inline" : ""}`}>
        <main className={`pd-app__main${wide ? " is-wide" : ""}`}>
          <WalletStrip />
          {children}
        </main>
        {drawer && (
          <Drawer open={drawerOpen} onClose={onDrawerClose ?? (() => undefined)} closeLabel={t("cheques.drawer.close")} label={drawerLabel ?? ""}>
            {drawer}
          </Drawer>
        )}
      </div>
    </div>
  );
}
