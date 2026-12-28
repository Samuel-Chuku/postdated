// Under the app bar: which wallet the page acts as, and anything it still needs. Nothing without a wallet.
import { Button } from "../ui/Button.tsx";
import { Id } from "../ui/Id.tsx";
import { Notice } from "../ui/Notice.tsx";
import { useI18n, type Key } from "../i18n/index.tsx";
import { connectWallet, disconnectWallet, useWallet, useWalletSetup } from "../lib/wallet.ts";
import "./wallet.css";

export function WalletStrip() {
  const { t } = useI18n();
  const { state, wallet } = useWallet();
  const setup = useWalletSetup(wallet);

  if (state.at === "off" || state.at === "connecting") return null;
  if (state.at === "missing" || state.at === "declined")
    return (
      <Notice
        kind="info"
        title={t(`wallet.${state.at}Title`)}
        action={
          <span className="pd-wallet__actions">
            {state.at === "missing" ? (
              <a href="https://varialwallet.com/" target="_blank" rel="noreferrer">
                {t("wallet.get")}
                <span className="pd-out" aria-hidden="true">{" ↗\uFE0E"}</span>
              </a>
            ) : (
              <Button kind="quiet" onClick={() => void connectWallet()}>
                {t("wallet.retry")}
              </Button>
            )}
            <Button kind="quiet" onClick={disconnectWallet}>
              {t("wallet.dismiss")}
            </Button>
          </span>
        }
      >
        {t(`wallet.${state.at}`)}
      </Notice>
    );

  const needs = setup.needs ?? [];
  return (
    <section className="pd-wallet" aria-label={t("wallet.label")}>
      <p className="pd-wallet__line">
        {t("wallet.using")} <Id value={state.address} kind="account" copy={false} />
        <Button kind="quiet" onClick={disconnectWallet}>
          {t("wallet.disconnect")}
        </Button>
      </p>
      {!state.testnet ? (
        <Notice kind="info" title={t("wallet.networkTitle")}>
          {t("wallet.network")}
        </Notice>
      ) : needs.length > 0 ? (
        <Notice
          kind="info"
          title={t("wallet.setupTitle")}
          action={
            <Button size="md" busy={!!setup.step} busyLabel={setup.step ? t(`wallet.step.${setup.step}`) : t("wallet.setup")} onClick={() => void setup.run()}>
              {t("wallet.setup")}
            </Button>
          }
        >
          {t("wallet.setupText", { list: needs.map((n) => t(`wallet.need.${n}`)).join(", ") })}
          {setup.error && <p className="pd-wallet__error">{walletError(t, setup.error.errorName) ?? setup.error.message}</p>}
        </Notice>
      ) : null}
    </section>
  );
}

/** The wallet's own refusals in the visitor's language; undefined for any other error. */
export function walletError(t: (k: Key) => string, name?: string): string | undefined {
  return name === "WalletDeclined" || name === "WalletNetwork" || name === "WalletAccount" ? t(`wallet.error.${name}`) : undefined;
}
