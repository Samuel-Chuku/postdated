import { useEffect, useRef, useState } from "react";
import type { Role } from "@postdated/sdk";
import { short } from "../lib/format.ts";
import { net } from "../lib/net.ts";
import { useTween } from "../lib/hooks.ts";
import { useI18n, type Key } from "../i18n/index.tsx";

const ROLE_MARK: Record<Role, string> = { payer: "P", receiver: "R", saver: "S" };

/** Balance with a short-lived "+2,500" / "−2,000" tag when it changes. */
function Balance({ value }: { value?: bigint }) {
  const { money } = useI18n();
  const shown = useTween(value);
  const prev = useRef(value);
  const [delta, setDelta] = useState<{ d: bigint; key: number } | undefined>();
  useEffect(() => {
    if (value !== undefined && prev.current !== undefined && value !== prev.current) {
      setDelta({ d: value - prev.current, key: Date.now() });
      const t = setTimeout(() => setDelta(undefined), 2600);
      prev.current = value;
      return () => clearTimeout(t);
    }
    prev.current = value;
  }, [value]);
  return (
    <span className="wallet__bal">
      <span className="mono wallet__num">{shown !== undefined ? money(shown) : "—"}</span>
      <span className="wallet__ccy">USDC</span>
      {delta && (
        <span key={delta.key} className={`wallet__delta mono ${delta.d > 0n ? "is-up" : "is-down"}`} aria-hidden="true">
          {delta.d > 0n ? "+" : "−"}
          {money(delta.d > 0n ? delta.d : -delta.d, 0)}
        </span>
      )}
    </span>
  );
}

export function Wallets({
  addresses,
  balances,
  locked,
}: {
  addresses: Partial<Record<Role, string>>;
  balances: Partial<Record<Role, bigint>>;
  /** USDC held by the cheque contract for this visit's cheque. */
  locked?: bigint;
}) {
  const { t } = useI18n();
  return (
    <ul className={`wallets${locked !== undefined ? " wallets--four" : ""}`} aria-live="polite">
      {(["payer", "receiver", "saver"] as Role[]).map((role) => {
        const address = addresses[role];
        return (
          <li key={role} className={`wallet wallet--${role}${address ? "" : " wallet--none"}`}>
            <span className="wallet__mark" aria-hidden="true">
              {ROLE_MARK[role]}
            </span>
            <span className="wallet__who">
              <span className="wallet__role">{t(`roles.${role}` as Key)}</span>
              {address ? (
                <a className="mono wallet__addr" href={`${net.explorer}/account/${address}`} target="_blank" rel="noreferrer" title={t("wallet.open")}>
                  {short(address, 4)}
                </a>
              ) : (
                <span className="wallet__addr wallet__addr--none">{t(`jobs.${role}` as Key)}</span>
              )}
            </span>
            <Balance value={address ? balances[role] : undefined} />
          </li>
        );
      })}
      {locked !== undefined && (
        <li className="wallet wallet--vault">
          <span className="wallet__mark" aria-hidden="true">
            <svg viewBox="0 0 16 16">
              <rect x="3" y="7" width="10" height="7" rx="1.5" />
              <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
            </svg>
          </span>
          <span className="wallet__who">
            <span className="wallet__role">{t("wallet.locked")}</span>
            <a className="mono wallet__addr" href={`${net.explorer}/contract/${net.contracts.cheque}`} target="_blank" rel="noreferrer">
              {short(net.contracts.cheque, 4)}
            </a>
          </span>
          <Balance value={locked} />
        </li>
      )}
    </ul>
  );
}
