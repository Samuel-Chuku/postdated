// Who signs on the Write page: the connected wallet or this tab's Northwind. Shared by its two forms, one cheque or a list.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { DemoAccounts, type SetupStep, type Signer } from "@postdated/sdk";
import { Button } from "../ui/Button.tsx";
import { useI18n } from "../i18n/index.tsx";
import { payerReady, setUpDemo } from "../lib/demo-setup.ts";
import { pd } from "../lib/net.ts";
import { loadSession } from "../lib/session.ts";
import { connectWallet, useWallet } from "../lib/wallet.ts";
import "../ui/fields.css";
import "./write.css";

export type From = "wallet" | "demo";

export function usePayer(first?: From) {
  const [session, setSession] = useState(loadSession);
  const demo = useMemo(() => (session.secrets && payerReady(session) ? new DemoAccounts(pd, session.secrets) : undefined), [session]);
  const { wallet, rev } = useWallet();

  // The wallet pays when one is connected, else this tab's Northwind. With both, the visitor picks.
  const [pick, setFrom] = useState<From | undefined>(first);
  const from: From = !wallet ? "demo" : !demo ? "wallet" : (pick ?? "wallet");
  const byWallet = from === "wallet";
  const signer: Signer | undefined = byWallet ? wallet?.signer : demo?.keys.payer;
  const id = signer?.publicKey();

  const [balance, setBalance] = useState<bigint | undefined>();
  const [paid, setPaid] = useState(0);
  useEffect(() => {
    setBalance(undefined);
    if (!id) return;
    let live = true;
    pd.usdcBalance(id)
      .then((b) => live && setBalance(b))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [id, paid, rev]);

  // No Northwind in this tab yet: make the demo accounts here.
  const [setup, setSetup] = useState<{ step?: SetupStep; failed?: boolean }>({});
  /** True once the accounts are ready. */
  const setUp = async () => {
    setSetup({ step: "fund" });
    try {
      setSession(await setUpDemo((step) => setSetup({ step })));
      setFrom("demo");
      setSetup({});
      return true;
    } catch {
      setSetup({ failed: true });
      return false;
    }
  };

  return { demo, wallet, rev, from, setFrom, byWallet, signer, id, balance, refresh: () => setPaid((n) => n + 1), setup, setUp };
}

export type Payer = ReturnType<typeof usePayer>;

/** A labelled choice between a few options, as segments; with `cards`, as larger cards with a picture and a line each. */
export function Choice<T extends string>({ label, options, value, onChange, disabled, cards, children }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void; disabled?: boolean; cards?: Record<T, { icon: ReactNode; hint: string }>; children?: ReactNode }) {
  return (
    <fieldset className="pd-write__payee" disabled={disabled}>
      <legend className="pd-input__label">{label}</legend>
      {options.length > 1 && (
        <div className={cards ? "pd-pick" : "pd-days"} role="radiogroup" aria-label={label}>
          {options.map(([k, text]) => (
            <button key={k} type="button" role="radio" aria-checked={value === k} aria-label={cards && text} className={`${cards ? "pd-pick__card" : "pd-days__seg"}${value === k ? " is-on" : ""}`} onClick={() => onChange(k)}>
              {cards ? (
                <>
                  <span className="pd-pick__icon">{cards[k].icon}</span>
                  <span className="pd-pick__words">
                    <span className="pd-pick__name">{text}</span>
                    <span className="pd-pick__hint">{cards[k].hint}</span>
                  </span>
                </>
              ) : (
                text
              )}
            </button>
          ))}
        </div>
      )}
      {children}
    </fieldset>
  );
}

export function ConnectButton({ kind }: { kind: "primary" | "quiet" }) {
  const { t } = useI18n();
  const { state } = useWallet();
  return (
    <Button kind={kind} busy={state.at === "connecting"} busyLabel={t("wallet.connecting")} onClick={() => void connectWallet()}>
      {t(kind === "quiet" ? "wallet.useMine" : "wallet.connect")}
    </Button>
  );
}

/** Pay from the wallet or as Northwind, when this tab has both. With only Northwind, it says so and offers the wallet. */
export function PayFrom({ payer, disabled }: { payer: Payer; disabled: boolean }) {
  const { t } = useI18n();
  if (!payer.demo) return null;
  if (!payer.wallet)
    return (
      <p className="pd-write__from">
        {t("wallet.demoPays")} {!disabled && <ConnectButton kind="quiet" />}
      </p>
    );
  return (
    <Choice label={t("wallet.from")} options={[["wallet", t("wallet.mine")], ["demo", t("names.payer")]]} value={payer.from} onChange={payer.setFrom} disabled={disabled}>
      {payer.from === "demo" && <span className="pd-input__help">{t("wallet.demoHelp")}</span>}
    </Choice>
  );
}
